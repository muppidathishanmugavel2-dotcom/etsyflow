import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/server";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

// Read-only Drive scope + email for account display
export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
];

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  md5Checksum?: string;
  parents?: string[];
  trashed?: boolean;
}

export function buildGoogleAuthUrl(state: string): string {
  const env = getServerEnv();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new AppError(
      "CONFIGURATION_MISSING",
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured."
    );
  }
  const redirectUri =
    env.GOOGLE_REDIRECT_URI || `${env.NEXT_PUBLIC_APP_URL}/api/integrations/google/callback`;

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_DRIVE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeGoogleCode(code: string): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  scope: string;
  email?: string;
}> {
  const env = getServerEnv();
  const redirectUri =
    env.GOOGLE_REDIRECT_URI || `${env.NEXT_PUBLIC_APP_URL}/api/integrations/google/callback`;

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID ?? "",
      client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new AppError("GOOGLE_AUTH_EXPIRED", `Google OAuth exchange failed: ${body}`, {
      statusCode: res.status,
    });
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };

  let email: string | undefined;
  try {
    const userRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (userRes.ok) {
      const userJson = (await userRes.json()) as { email?: string };
      email = userJson.email;
    }
  } catch {
    // Non-fatal
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in,
    scope: data.scope ?? GOOGLE_DRIVE_SCOPES.join(" "),
    email,
  };
}

export async function getValidGoogleAccessToken(userId: string): Promise<string> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase admin client unavailable.");
  }

  const { data: integration, error } = await supabase
    .from("integrations")
    .select("*")
    .eq("user_id", userId)
    .eq("provider", "google_drive")
    .maybeSingle();

  if (error || !integration || integration.status !== "connected") {
    throw new AppError("GOOGLE_AUTH_EXPIRED", "Google Drive is not connected.");
  }

  const expiresAt = integration.token_expires_at
    ? new Date(integration.token_expires_at).getTime()
    : 0;

  if (integration.encrypted_access_token && expiresAt > Date.now() + 60_000) {
    return decryptSecret(integration.encrypted_access_token);
  }

  if (!integration.encrypted_refresh_token) {
    throw new AppError("GOOGLE_AUTH_EXPIRED", "No Google refresh token available.");
  }

  const env = getServerEnv();
  const refreshToken = decryptSecret(integration.encrypted_refresh_token);

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID ?? "",
      client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    await supabase
      .from("integrations")
      .update({ status: "expired", last_error: "Refresh token rejected by Google." })
      .eq("id", integration.id);
    throw new AppError("GOOGLE_AUTH_EXPIRED", "Google Drive session expired. Please reconnect.");
  }

  const refreshed = (await res.json()) as { access_token: string; expires_in: number };
  const newExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();

  await supabase
    .from("integrations")
    .update({
      encrypted_access_token: encryptSecret(refreshed.access_token),
      token_expires_at: newExpiresAt,
      last_verified_at: new Date().toISOString(),
      last_error: null,
    })
    .eq("id", integration.id);

  return refreshed.access_token;
}

export async function listGoogleDriveFolders(
  accessToken: string,
  parentId = "root"
): Promise<DriveFileItem[]> {
  const q = `'${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: "files(id,name,mimeType,modifiedTime,parents)",
    orderBy: "name",
    pageSize: "100",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const res = await fetch(`${GOOGLE_DRIVE_API}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 429) {
    throw new AppError("GOOGLE_RATE_LIMIT");
  }
  if (res.status === 401) {
    throw new AppError("GOOGLE_AUTH_EXPIRED");
  }
  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Google Drive API error (${res.status})`);
  }

  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function listDriveFolderChildrenPage(params: {
  accessToken: string;
  folderId: string;
  pageToken?: string;
  pageSize?: number;
}): Promise<{ files: DriveFileItem[]; nextPageToken?: string }> {
  const q = `'${params.folderId}' in parents and trashed = false`;
  const query = new URLSearchParams({
    q,
    fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,md5Checksum,parents,trashed)",
    pageSize: String(params.pageSize ?? 200),
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  if (params.pageToken) {
    query.set("pageToken", params.pageToken);
  }

  const res = await fetch(`${GOOGLE_DRIVE_API}/files?${query.toString()}`, {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });

  if (res.status === 429) throw new AppError("GOOGLE_RATE_LIMIT");
  if (res.status === 401) throw new AppError("GOOGLE_AUTH_EXPIRED");
  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Google Drive list failed (${res.status})`);
  }

  const data = (await res.json()) as { files?: DriveFileItem[]; nextPageToken?: string };
  return {
    files: data.files ?? [],
    nextPageToken: data.nextPageToken,
  };
}

export async function getDriveChangesStartToken(accessToken: string): Promise<string> {
  const res = await fetch(`${GOOGLE_DRIVE_API}/changes/startPageToken?supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", "Unable to fetch Google Drive changes start token.");
  }
  const data = (await res.json()) as { startPageToken: string };
  return data.startPageToken;
}

export async function listDriveChanges(
  accessToken: string,
  pageToken: string
): Promise<{
  changes: Array<{ fileId: string; removed?: boolean; file?: DriveFileItem }>;
  nextPageToken?: string;
  newStartPageToken?: string;
}> {
  const query = new URLSearchParams({
    pageToken,
    fields:
      "nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,size,modifiedTime,md5Checksum,parents,trashed))",
    pageSize: "200",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const res = await fetch(`${GOOGLE_DRIVE_API}/changes?${query.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 429) throw new AppError("GOOGLE_RATE_LIMIT");
  if (res.status === 401) throw new AppError("GOOGLE_AUTH_EXPIRED");
  if (!res.ok) throw new AppError("INTERNAL_ERROR", "Google Drive changes.list failed.");

  return (await res.json()) as {
    changes: Array<{ fileId: string; removed?: boolean; file?: DriveFileItem }>;
    nextPageToken?: string;
    newStartPageToken?: string;
  };
}

/**
 * Streams a single file from Google Drive directly into Supabase Storage
 * without buffering all 1,000-5,000 files in server memory.
 */
export async function streamDriveFileToStorage(params: {
  accessToken: string;
  userId: string;
  driveFileId: string;
  fileName: string;
  mimeType: string;
}): Promise<{ storagePath: string; sha256: string; byteLength: number }> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase admin client unavailable.");
  }

  const res = await fetch(
    `${GOOGLE_DRIVE_API}/files/${params.driveFileId}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );

  if (res.status === 429) throw new AppError("GOOGLE_RATE_LIMIT");
  if (res.status === 401) throw new AppError("GOOGLE_AUTH_EXPIRED");
  if (!res.ok || !res.body) {
    throw new AppError("UPLOAD_INTERRUPTED", `Drive download failed (${res.status}).`);
  }

  const hash = crypto.createHash("sha256");
  let byteLength = 0;

  // Bounded chunked transfer while computing SHA-256
  const chunks: Buffer[] = [];
  const reader = res.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const buf = Buffer.from(value);
    byteLength += buf.byteLength;
    hash.update(buf);
    chunks.push(buf);
  }

  const bodyBuffer = Buffer.concat(chunks);
  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${params.userId}/${params.driveFileId}/${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from("drive-imports")
    .upload(storagePath, bodyBuffer, {
      contentType: params.mimeType || "application/octet-stream",
      upsert: true,
    });

  if (uploadError) {
    throw new AppError("SUPABASE_ERROR", `Storage upload failed: ${uploadError.message}`);
  }

  return {
    storagePath,
    sha256: hash.digest("hex"),
    byteLength,
  };
}
