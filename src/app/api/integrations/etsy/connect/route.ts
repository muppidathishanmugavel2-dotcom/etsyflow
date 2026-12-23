import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { generateOAuthState, generatePkcePair } from "@/lib/security/crypto";
import { buildEtsyAuthUrl } from "@/lib/etsy/client";
import { toErrorResponse } from "@/lib/errors";

export async function GET() {
  try {
    await requireUser();
    const state = generateOAuthState();
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const authUrl = buildEtsyAuthUrl({ state, codeChallenge });

    const cookieStore = await cookies();
    cookieStore.set("etsyflow_etsy_state", state, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 600,
      path: "/",
    });
    cookieStore.set("etsyflow_etsy_verifier", codeVerifier, {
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
