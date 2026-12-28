import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { enqueueJob } from "@/lib/queues/pgmq";
import { runDailyAutoDraftPipeline } from "@/lib/automation/daily-pipeline";

export async function GET(request: NextRequest) {
  const { CRON_SECRET } = getServerEnv();
  if (!CRON_SECRET || request.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminSupabaseClient();
  if (!supabase) return NextResponse.json({ ok: false, reason: "Supabase unconfigured" });

  const { data: sources } = await supabase
    .from("drive_sources")
    .select("id, user_id, drive_folder_id, folder_path")
    .eq("sync_enabled", true)
    .limit(50);

  const userIds = new Set<string>();
  let queued = 0;

  for (const src of sources ?? []) {
    userIds.add(src.user_id);
    await enqueueJob({
      queueName: "drive_scan",
      userId: src.user_id,
      jobType: "scheduled_incremental_scan",
      payload: {
        driveSourceId: src.id,
        folderId: src.drive_folder_id,
        folderPath: src.folder_path,
      },
      idempotencyKey: `cron-scan:${src.id}:${new Date().toISOString().slice(0, 13)}`,
    });
    queued++;
  }

  const results: Array<{ userId: string; jobsProcessed: number; draftsCreated: number; errors: number }> = [];
  for (const uid of userIds) {
    const res = await runDailyAutoDraftPipeline(uid);
    results.push({ userId: uid, ...res });
  }

  return NextResponse.json({ ok: true, queued, results });
}
