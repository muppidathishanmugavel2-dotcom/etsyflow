import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { enqueueJob, QUEUE_NAMES, type QueueName } from "@/lib/queues/pgmq";
import { processQueueWorkers } from "@/lib/queues/worker";
import { toErrorResponse } from "@/lib/errors";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = (await request.json().catch(() => ({}))) as {
      queues?: QueueName[];
    };

    const supabase = createAdminSupabaseClient();
    if (supabase) {
      // Backfill any pending files that don't have a storage_path yet
      const { data: pendingFiles } = await supabase
        .from("files")
        .select("id, drive_file_id, original_name, mime_type")
        .eq("user_id", user.id)
        .eq("processing_status", "pending")
        .is("storage_path", null)
        .limit(10);

      for (const f of pendingFiles ?? []) {
        await enqueueJob({
          queueName: "file_download",
          userId: user.id,
          jobType: "download_file",
          payload: {
            fileId: f.id,
            driveFileId: f.drive_file_id,
            fileName: f.original_name,
            mimeType: f.mime_type,
          },
          idempotencyKey: `dl-retry:${f.id}:${Math.floor(Date.now() / 60000)}`,
        });
      }
    }

    const validQueues = (body.queues ?? [...QUEUE_NAMES]).filter((q) =>
      (QUEUE_NAMES as readonly string[]).includes(q)
    );

    const result = await processQueueWorkers(validQueues.length > 0 ? validQueues : [...QUEUE_NAMES]);

    if (supabase) {
      const { data: sources } = await supabase
        .from("drive_sources")
        .select("id")
        .eq("user_id", user.id);

      for (const src of sources ?? []) {
        const [{ count: discovered }, { count: imported }, { count: pending }] = await Promise.all([
          supabase
            .from("files")
            .select("*", { count: "exact", head: true })
            .eq("drive_source_id", src.id),
          supabase
            .from("files")
            .select("*", { count: "exact", head: true })
            .eq("drive_source_id", src.id)
            .not("storage_path", "is", null),
          supabase
            .from("files")
            .select("*", { count: "exact", head: true })
            .eq("drive_source_id", src.id)
            .eq("processing_status", "pending"),
        ]);

        await supabase
          .from("drive_sources")
          .update({
            total_files_discovered: discovered ?? 0,
            total_files_imported: imported ?? 0,
            processing_status: (discovered ?? 0) > 0 && (pending ?? 0) === 0 ? "completed" : "scanning",
            last_synced_at: new Date().toISOString(),
          })
          .eq("id", src.id);
      }
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
