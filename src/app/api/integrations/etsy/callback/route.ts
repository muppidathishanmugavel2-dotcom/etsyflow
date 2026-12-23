import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { ETSY_REQUIRED_SCOPES, exchangeEtsyCode, getUserShop } from "@/lib/etsy/client";
import { encryptSecret } from "@/lib/security/crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { logActivity } from "@/lib/activity";
import { getServerEnv } from "@/lib/env";

export async function GET(request: NextRequest) {
  const env = getServerEnv();
  const baseUrl = env.NEXT_PUBLIC_APP_URL;

  try {
    const user = await requireUser();
    const code = request.nextUrl.searchParams.get("code");
    const state = request.nextUrl.searchParams.get("state");
    const errorParam = request.nextUrl.searchParams.get("error");

    if (errorParam) {
      return NextResponse.redirect(`${baseUrl}/integrations?error=${encodeURIComponent(errorParam)}`);
    }

    const cookieStore = await cookies();
    const expectedState = cookieStore.get("etsyflow_etsy_state")?.value;
    const codeVerifier = cookieStore.get("etsyflow_etsy_verifier")?.value;
    cookieStore.delete("etsyflow_etsy_state");
    cookieStore.delete("etsyflow_etsy_verifier");

    if (!code || !state || !expectedState || !codeVerifier || state !== expectedState) {
      return NextResponse.redirect(`${baseUrl}/integrations?error=invalid_etsy_oauth_state`);
    }

    const tokens = await exchangeEtsyCode({ code, codeVerifier });
    const shop = await getUserShop(tokens.accessToken, tokens.etsyUserId);

    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.redirect(`${baseUrl}/integrations?error=supabase_not_configured`);
    }

    await supabase.from("integrations").upsert(
      {
        user_id: user.id,
        provider: "etsy",
        status: "connected",
        account_identifier: shop.shop_name,
        scopes: ETSY_REQUIRED_SCOPES,
        encrypted_access_token: encryptSecret(tokens.accessToken),
        encrypted_refresh_token: encryptSecret(tokens.refreshToken),
        token_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
        last_verified_at: new Date().toISOString(),
        last_error: null,
        metadata: {
          etsy_user_id: tokens.etsyUserId,
          shop_id: shop.shop_id,
          shop_name: shop.shop_name,
          currency: shop.currency_code,
          shop_url: shop.url,
        },
      },
      { onConflict: "user_id,provider" }
    );

    await logActivity({
      userId: user.id,
      level: "success",
      category: "integration",
      action: "etsy_connected",
      message: `Connected Etsy shop "${shop.shop_name}" (ID: ${shop.shop_id}).`,
    });

    return NextResponse.redirect(`${baseUrl}/integrations?connected=etsy`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Etsy connection failed";
    return NextResponse.redirect(`${baseUrl}/integrations?error=${encodeURIComponent(msg)}`);
  }
}
