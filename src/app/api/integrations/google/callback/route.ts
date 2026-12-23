import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { exchangeGoogleCode, GOOGLE_DRIVE_SCOPES } from "@/lib/google/drive";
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
    const expectedState = cookieStore.get("etsyflow_google_state")?.value;
    cookieStore.delete("etsyflow_google_state");

    if (!code || !state || !expectedState || state !== expectedState) {
      return NextResponse.redirect(`${baseUrl}/integrations?error=invalid_oauth_state`);
    }

    const tokens = await exchangeGoogleCode(code);
    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.redirect(`${baseUrl}/integrations?error=supabase_not_configured`);
    }

    await supabase.from("integrations").upsert(
      {
        user_id: user.id,
        provider: "google_drive",
        status: "connected",
        account_identifier: tokens.email ?? "Google Account",
        scopes: GOOGLE_DRIVE_SCOPES,
        encrypted_access_token: encryptSecret(tokens.accessToken),
        encrypted_refresh_token: tokens.refreshToken
          ? encryptSecret(tokens.refreshToken)
          : undefined,
        token_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
        last_verified_at: new Date().toISOString(),
        last_error: null,
      },
      { onConflict: "user_id,provider" }
    );

    await logActivity({
      userId: user.id,
      level: "success",
      category: "integration",
      action: "google_drive_connected",
      message: `Connected Google Drive (${tokens.email ?? "account"}).`,
    });

    return NextResponse.redirect(`${baseUrl}/integrations?connected=google_drive`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Google connection failed";
    return NextResponse.redirect(`${baseUrl}/integrations?error=${encodeURIComponent(msg)}`);
  }
}
