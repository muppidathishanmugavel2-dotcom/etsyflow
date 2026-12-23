import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { generateOAuthState } from "@/lib/security/crypto";
import { buildGoogleAuthUrl } from "@/lib/google/drive";
import { toErrorResponse } from "@/lib/errors";

export async function GET() {
  try {
    await requireUser();
    const state = generateOAuthState();
    const authUrl = buildGoogleAuthUrl(state);

    const cookieStore = await cookies();
    cookieStore.set("etsyflow_google_state", state, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 600,
      path: "/",
    });

    return NextResponse.redirect(authUrl);
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
