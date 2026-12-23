import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { toErrorResponse } from "@/lib/errors";
import { logActivity } from "@/lib/activity";

export async function POST() {
  try {
    const user = await requireUser();
    const supabase = createAdminSupabaseClient();
    if (supabase) {
      await supabase
        .from("integrations")
        .update({
          status: "disconnected",
          encrypted_access_token: null,
          encrypted_refresh_token: null,
          token_expires_at: null,
        })
        .eq("user_id", user.id)
        .eq("provider", "google_drive");

      await logActivity({
        userId: user.id,
        level: "info",
        category: "integration",
        action: "google_drive_disconnected",
        message: "Disconnected Google Drive integration.",
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
