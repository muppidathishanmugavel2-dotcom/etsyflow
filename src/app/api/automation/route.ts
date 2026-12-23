import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { enqueueJob, type QueueName } from "@/lib/queues/pgmq";
import { toErrorResponse } from "@/lib/errors";
import { logActivity } from "@/lib/activity";

const actionSchema = z.object({
  action: z.enum(["pause_all", "resume_all", "stop_publishing", "resume_publishing", "retry_failed"]),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const { action } = actionSchema.parse(await request.json());
    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    if (action === "pause_all") {
      await supabase.from("app_settings").update({ automation_paused: true }).eq("user_id", user.id);
    } else if (action === "resume_all") {
      await supabase.from("app_settings").update({ automation_paused: false }).eq("user_id", user.id);
    } else if (action === "stop_publishing") {
      await supabase.from("app_settings").update({ publishing_paused: true }).eq("user_id", user.id);
    } else if (action === "resume_publishing") {
      await supabase.from("app_settings").update({ publishing_paused: false }).eq("user_id", user.id);
    } else if (action === "retry_failed") {
      const { data: failedJobs } = await supabase
        .from("sync_jobs")
        .select("*")
        .eq("user_id", user.id)
        .in("processing_status", ["failed", "dead_letter"])
        .limit(50);

      for (const job of failedJobs ?? []) {
        await enqueueJob({
          queueName: job.queue_name as QueueName,
          userId: user.id,
          jobType: job.job_type,
          payload: (job.payload ?? {}) as Record<string, unknown>,
        });
      }
    }

    await logActivity({
      userId: user.id,
      level: "info",
      category: "automation",
      action,
      message: `Automation control executed: ${action}.`,
    });

    return NextResponse.json({ ok: true, action });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
