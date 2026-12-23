import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { toErrorResponse } from "@/lib/errors";
import { logActivity } from "@/lib/activity";

export async function GET() {
  try {
    const user = await requireUser();
    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const [{ data: settings }, { data: profile }] = await Promise.all([
      supabase.from("app_settings").select("*").eq("user_id", user.id).maybeSingle(),
      supabase
        .from("profiles")
        .select("seller_rights_confirmed, seller_rights_confirmed_at")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

    return NextResponse.json({ settings, profile });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = (await request.json()) as Record<string, unknown>;
    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    if (typeof body.seller_rights_confirmed === "boolean") {
      await supabase
        .from("profiles")
        .update({
          seller_rights_confirmed: body.seller_rights_confirmed,
          seller_rights_confirmed_at: body.seller_rights_confirmed
            ? new Date().toISOString()
            : null,
        })
        .eq("id", user.id);
    }

    const allowedKeys = new Set([
      "automation_paused",
      "publishing_paused",
      "publishing_mode",
      "sandbox_mode",
      "drive_sync_frequency_minutes",
      "auto_process_new_files",
      "auto_generate_bundles",
      "auto_generate_previews",
      "auto_generate_seo",
      "auto_recommend_prices",
      "auto_publish_eligible",
      "auto_sync_orders",
      "daily_publishing_limit",
      "max_concurrent_jobs",
      "min_ai_confidence",
      "default_price_cents",
      "min_price_cents",
      "max_price_cents",
      "default_currency",
      "duplicate_sensitivity",
      "ai_provider",
      "ai_model",
      "ai_temperature",
      "ai_max_tokens",
    ]);

    const updates: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body)) {
      if (allowedKeys.has(k)) updates[k] = v;
    }

    if (Object.keys(updates).length > 0) {
      await supabase
        .from("app_settings")
        .upsert({ user_id: user.id, ...updates }, { onConflict: "user_id" });
    }

    await logActivity({
      userId: user.id,
      level: "info",
      category: "settings",
      action: "settings_updated",
      message: "Updated EtsyFlow automation and platform settings.",
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
