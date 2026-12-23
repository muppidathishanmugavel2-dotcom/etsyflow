import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { enqueueJob } from "@/lib/queues/pgmq";
import { toErrorResponse } from "@/lib/errors";
import { logActivity } from "@/lib/activity";

const scanRequestSchema = z.object({
  driveFolderId: z.string().min(1),
  folderName: z.string().min(1),
  folderPath: z.string().default("/"),
  includeSubfolders: z.boolean().default(true),
  excludedFolderIds: z.array(z.string()).default([]),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = scanRequestSchema.parse(await request.json());

    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const { data: source, error } = await supabase
      .from("drive_sources")
      .upsert(
        {
          user_id: user.id,
          drive_folder_id: body.driveFolderId,
          folder_name: body.folderName,
          folder_path: body.folderPath,
          include_subfolders: body.includeSubfolders,
          excluded_folder_ids: body.excludedFolderIds,
          processing_status: "scanning",
        },
        { onConflict: "user_id,drive_folder_id" }
      )
      .select("id")
      .single();

    if (error || !source) {
      return NextResponse.json({ error: error?.message ?? "Failed to save drive source" }, { status: 500 });
    }

    const { jobId } = await enqueueJob({
      queueName: "drive_scan",
      userId: user.id,
      jobType: "scan_root_folder",
      payload: {
        driveSourceId: source.id,
        folderId: body.driveFolderId,
        folderPath: body.folderPath,
      },
      idempotencyKey: `scan:${source.id}:${Date.now()}`,
    });

    await logActivity({
      userId: user.id,
      level: "info",
      category: "drive",
      action: "drive_scan_queued",
      message: `Queued Google Drive scan for folder "${body.folderName}".`,
      resourceType: "drive_source",
      resourceId: source.id,
    });

    return NextResponse.json({ ok: true, driveSourceId: source.id, jobId });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
