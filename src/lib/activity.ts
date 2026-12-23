import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { redactSecrets } from "@/lib/errors";

export type ActivityLevel = "info" | "warning" | "error" | "success";

export async function logActivity(params: {
  userId: string;
  level?: ActivityLevel;
  category: string;
  action: string;
  message: string;
  resourceType?: string;
  resourceId?: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return;

  try {
    await supabase.from("activity_logs").insert({
      user_id: params.userId,
      level: params.level ?? "info",
      category: params.category,
      action: params.action,
      message: redactSecrets(params.message),
      resource_type: params.resourceType ?? null,
      resource_id: params.resourceId ?? null,
      details: params.details ?? {},
    });
  } catch (err) {
    console.error("Failed to write activity_log:", err);
  }
}
