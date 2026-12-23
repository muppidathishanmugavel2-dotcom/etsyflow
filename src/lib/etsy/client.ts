import { getServerEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import type { EtsyDraftListingPayload } from "@/lib/etsy/payload-validator";

const ETSY_AUTH_URL = "https://www.etsy.com/oauth/connect";
const ETSY_TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
const ETSY_API_BASE = "https://api.etsy.com/v3/application";

export const ETSY_REQUIRED_SCOPES = ["listings_r", "listings_w", "transactions_r"];

function getEtsyApiKeyHeader(): string {
  const env = getServerEnv();
  if (!env.ETSY_API_KEYSTRING) {
    throw new AppError("CONFIGURATION_MISSING", "ETSY_API_KEYSTRING is not configured.");
  }
  return env.ETSY_SHARED_SECRET
    ? `${env.ETSY_API_KEYSTRING}:${env.ETSY_SHARED_SECRET}`
    : env.ETSY_API_KEYSTRING;
}

export function buildEtsyAuthUrl(params: { state: string; codeChallenge: string }): string {
  const env = getServerEnv();
  if (!env.ETSY_API_KEYSTRING) {
    throw new AppError("CONFIGURATION_MISSING", "ETSY_API_KEYSTRING must be configured.");
  }
  const redirectUri =
    env.ETSY_REDIRECT_URI || `${env.NEXT_PUBLIC_APP_URL}/api/integrations/etsy/callback`;

  const query = new URLSearchParams({
    response_type: "code",
    redirect_uri: redirectUri,
    scope: ETSY_REQUIRED_SCOPES.join(" "),
    client_id: env.ETSY_API_KEYSTRING,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
  });

  return `${ETSY_AUTH_URL}?${query.toString()}`;
}

export async function exchangeEtsyCode(params: {
  code: string;
  codeVerifier: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  etsyUserId: string;
}> {
  const env = getServerEnv();
  const redirectUri =
    env.ETSY_REDIRECT_URI || `${env.NEXT_PUBLIC_APP_URL}/api/integrations/etsy/callback`;

  const res = await fetch(ETSY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: env.ETSY_API_KEYSTRING ?? "",
      redirect_uri: redirectUri,
      code: params.code,
      code_verifier: params.codeVerifier,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new AppError("ETSY_AUTH_ERROR", `Etsy OAuth exchange failed: ${body}`, {
      statusCode: res.status,
    });
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  // Etsy access tokens are prefixed with "<user_id>.<token>"
  const etsyUserId = data.access_token.split(".")[0] ?? "";

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in,
    etsyUserId,
  };
}

export async function getValidEtsySession(userId: string): Promise<{
  accessToken: string;
  shopId: number;
  shopName: string;
  currency: string;
}> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase admin client unavailable.");
  }

  const { data: integration, error } = await supabase
    .from("integrations")
    .select("*")
    .eq("user_id", userId)
    .eq("provider", "etsy")
    .maybeSingle();

  if (error || !integration || integration.status !== "connected") {
    throw new AppError("ETSY_AUTH_ERROR", "Etsy shop is not connected.");
  }

  const meta = (integration.metadata ?? {}) as {
    shop_id?: number;
    shop_name?: string;
    currency?: string;
  };
  if (!meta.shop_id) {
    throw new AppError("ETSY_AUTH_ERROR", "Connected Etsy integration is missing shop_id.");
  }

  const expiresAt = integration.token_expires_at
    ? new Date(integration.token_expires_at).getTime()
    : 0;

  if (integration.encrypted_access_token && expiresAt > Date.now() + 60_000) {
    return {
      accessToken: decryptSecret(integration.encrypted_access_token),
      shopId: meta.shop_id,
      shopName: meta.shop_name ?? "Connected Shop",
      currency: meta.currency ?? "USD",
    };
  }

  if (!integration.encrypted_refresh_token) {
    throw new AppError("ETSY_AUTH_ERROR", "Etsy refresh token missing. Please reconnect.");
  }

  const env = getServerEnv();
  const refreshToken = decryptSecret(integration.encrypted_refresh_token);

  const res = await fetch(ETSY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: env.ETSY_API_KEYSTRING ?? "",
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) {
    await supabase
      .from("integrations")
      .update({ status: "expired", last_error: "Etsy refresh token expired or revoked." })
      .eq("id", integration.id);
    throw new AppError("ETSY_AUTH_ERROR", "Etsy session expired. Please reconnect.");
  }

  const refreshed = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  await supabase
    .from("integrations")
    .update({
      encrypted_access_token: encryptSecret(refreshed.access_token),
      encrypted_refresh_token: encryptSecret(refreshed.refresh_token),
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      last_verified_at: new Date().toISOString(),
      last_error: null,
    })
    .eq("id", integration.id);

  return {
    accessToken: refreshed.access_token,
    shopId: meta.shop_id,
    shopName: meta.shop_name ?? "Connected Shop",
    currency: meta.currency ?? "USD",
  };
}

async function etsyFetch<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("x-api-key", getEtsyApiKeyHeader());

  const res = await fetch(`${ETSY_API_BASE}${path}`, { ...init, headers });

  if (res.status === 429) {
    throw new AppError("ETSY_RATE_LIMIT");
  }
  if (res.status === 401 || res.status === 403) {
    throw new AppError("ETSY_AUTH_ERROR", `Etsy authorization error (${res.status}).`);
  }
  if (!res.ok) {
    const errBody = await res.text();
    throw new AppError(
      res.status === 400 || res.status === 422 ? "ETSY_VALIDATION_ERROR" : "INTERNAL_ERROR",
      `Etsy API error (${res.status}): ${errBody}`,
      { statusCode: res.status }
    );
  }

  return (await res.json()) as T;
}

export async function getUserShop(accessToken: string, etsyUserId: string) {
  return etsyFetch<{
    shop_id: number;
    shop_name: string;
    currency_code: string;
    url: string;
    listing_active_count: number;
  }>(`/users/${etsyUserId}/shops`, accessToken);
}

export async function createDraftDigitalListing(params: {
  accessToken: string;
  shopId: number;
  payload: EtsyDraftListingPayload;
}) {
  return etsyFetch<{ listing_id: number; state: string; url?: string }>(
    `/shops/${params.shopId}/listings`,
    params.accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params.payload),
    }
  );
}

export async function uploadListingImage(params: {
  accessToken: string;
  shopId: number;
  listingId: number;
  imageBuffer: Buffer;
  fileName: string;
  rank: number;
}) {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(params.imageBuffer)], { type: "image/png" });
  form.append("image", blob, params.fileName);
  form.append("rank", String(params.rank));

  return etsyFetch<{ listing_image_id: number }>(
    `/shops/${params.shopId}/listings/${params.listingId}/images`,
    params.accessToken,
    { method: "POST", body: form }
  );
}

export async function uploadListingDigitalFile(params: {
  accessToken: string;
  shopId: number;
  listingId: number;
  fileBuffer: Buffer;
  fileName: string;
  rank: number;
}) {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(params.fileBuffer)], {
    type: "application/zip",
  });
  form.append("file", blob, params.fileName);
  form.append("name", params.fileName);
  form.append("rank", String(params.rank));

  return etsyFetch<{ listing_file_id: number; filename: string; size_bytes: number }>(
    `/shops/${params.shopId}/listings/${params.listingId}/files`,
    params.accessToken,
    { method: "POST", body: form }
  );
}

export async function updateEtsyListing(params: {
  accessToken: string;
  shopId: number;
  listingId: number;
  updates: Record<string, unknown>;
}) {
  return etsyFetch<{ listing_id: number; state: string; url?: string }>(
    `/shops/${params.shopId}/listings/${params.listingId}`,
    params.accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params.updates),
    }
  );
}

export async function getEtsyListing(accessToken: string, listingId: number) {
  return etsyFetch<{
    listing_id: number;
    state: string;
    title: string;
    views: number;
    num_favorers: number;
    url: string;
  }>(`/listings/${listingId}`, accessToken);
}

export async function listShopListings(params: {
  accessToken: string;
  shopId: number;
  state?: "active" | "draft" | "inactive" | "expired";
  limit?: number;
  offset?: number;
}) {
  const query = new URLSearchParams({
    state: params.state ?? "active",
    limit: String(params.limit ?? 50),
    offset: String(params.offset ?? 0),
  });
  return etsyFetch<{
    count: number;
    results: Array<{
      listing_id: number;
      title: string;
      state: string;
      listing_type: string;
      price: { amount: number; divisor: number; currency_code: string };
      views: number;
      num_favorers: number;
      url: string;
    }>;
  }>(`/shops/${params.shopId}/listings?${query.toString()}`, params.accessToken);
}

export async function listShopReceipts(params: {
  accessToken: string;
  shopId: number;
  minLastModified?: number;
  limit?: number;
  offset?: number;
}) {
  const query = new URLSearchParams({
    limit: String(params.limit ?? 50),
    offset: String(params.offset ?? 0),
  });
  if (params.minLastModified) {
    query.set("min_last_modified", String(params.minLastModified));
  }
  return etsyFetch<{
    count: number;
    results: Array<{
      receipt_id: number;
      created_timestamp: number;
      is_paid: boolean;
      status: string;
      grandtotal: { amount: number; divisor: number; currency_code: string };
      transactions: Array<{
        transaction_id: number;
        listing_id: number;
        title: string;
        quantity: number;
        price: { amount: number; divisor: number; currency_code: string };
      }>;
    }>;
  }>(`/shops/${params.shopId}/receipts?${query.toString()}`, params.accessToken);
}
