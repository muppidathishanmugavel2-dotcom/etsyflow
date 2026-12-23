import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { AppError, isRetryableError } from "@/lib/errors";

export const QUEUE_NAMES = [
  "drive_scan",
  "file_download",
  "file_analysis",
  "duplicate_detection",
  "bundle_generation",
  "ai_generation",
  "preview_generation",
  "package_generation",
  "etsy_publishing",
  "order_sync",
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

export interface QueueJobMessage {
  jobId: string;
  userId: string;
  jobType: string;
  payload: Record<string, unknown>;
}

export function computeBackoffSeconds(retryCount: number): number {
  return Math.min(3600, Math.pow(2, Math.max(0, retryCount)) * 30);
}

export async function enqueueJob(params: {
  queueName: QueueName;
  userId: string;
  jobType: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  delaySeconds?: number;
  maxRetries?: number;
}): Promise<{ jobId: string; deduplicated: boolean }> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase admin client unavailable.");
  }

  if (params.idempotencyKey) {
    const { data: existing } = await supabase
      .from("sync_jobs")
      .select("id, processing_status")
      .eq("idempotency_key", params.idempotencyKey)
      .maybeSingle();

    if (existing && existing.processing_status !== "failed" && existing.processing_status !== "dead_letter") {
      return { jobId: existing.id, deduplicated: true };
    }
  }

  const { data: jobRow, error: insertError } = await supabase
    .from("sync_jobs")
    .insert({
      user_id: params.userId,
      queue_name: params.queueName,
      job_type: params.jobType,
      payload: params.payload,
      processing_status: "pending",
      max_retries: params.maxRetries ?? 5,
      idempotency_key: params.idempotencyKey ?? null,
    })
    .select("id")
    .single();

  if (insertError || !jobRow) {
    throw new AppError("SUPABASE_ERROR", `Failed to create sync_jobs row: ${insertError?.message}`);
  }

  const msg: QueueJobMessage = {
    jobId: jobRow.id,
    userId: params.userId,
    jobType: params.jobType,
    payload: params.payload,
  };

  const { data: pgmqMsgId, error: rpcError } = await supabase.rpc("pgmq_send_job", {
    p_queue_name: params.queueName,
    p_message: msg,
    p_delay: params.delaySeconds ?? 0,
  });

  if (rpcError) {
    await supabase
      .from("sync_jobs")
      .update({ processing_status: "failed", error_message: rpcError.message })
      .eq("id", jobRow.id);
    throw new AppError("SUPABASE_ERROR", `Failed to enqueue PGMQ job: ${rpcError.message}`);
  }

  await supabase
    .from("sync_jobs")
    .update({ pgmq_msg_id: pgmqMsgId })
    .eq("id", jobRow.id);

  return { jobId: jobRow.id, deduplicated: false };
}

export async function readQueueBatch(
  queueName: QueueName,
  batchSize = 5,
  visibilityTimeoutSec = 120
) {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("pgmq_read_jobs", {
    p_queue_name: queueName,
    p_vt: visibilityTimeoutSec,
    p_qty: batchSize,
  });

  if (error) {
    console.error(`pgmq_read_jobs(${queueName}) error:`, error.message);
    return [];
  }

  return (data ?? []) as Array<{
    msg_id: number;
    read_ct: number;
    enqueued_at: string;
    vt: string;
    message: QueueJobMessage;
  }>;
}

export async function completeQueueJob(queueName: QueueName, msgId: number, jobId: string) {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return;

  await supabase.rpc("pgmq_archive_job", {
    p_queue_name: queueName,
    p_msg_id: msgId,
  });

  await supabase
    .from("sync_jobs")
    .update({
      processing_status: "completed",
      completed_at: new Date().toISOString(),
      error_message: null,
    })
    .eq("id", jobId);
}

export async function failQueueJob(params: {
  queueName: QueueName;
  msgId: number;
  jobId: string;
  error: unknown;
}) {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return;

  const errMessage =
    params.error instanceof Error ? params.error.message : "Unknown worker error";

  const { data: job } = await supabase
    .from("sync_jobs")
    .select("retry_count, max_retries, user_id, job_type, payload")
    .eq("id", params.jobId)
    .maybeSingle();

  const retryCount = (job?.retry_count ?? 0) + 1;
  const maxRetries = job?.max_retries ?? 5;
  const canRetry = isRetryableError(params.error) && retryCount <= maxRetries;

  if (canRetry && job) {
    const delaySec = computeBackoffSeconds(retryCount);
    const nextRetryAt = new Date(Date.now() + delaySec * 1000).toISOString();

    await supabase.rpc("pgmq_delete_job", {
      p_queue_name: params.queueName,
      p_msg_id: params.msgId,
    });

    await supabase.rpc("pgmq_send_job", {
      p_queue_name: params.queueName,
      p_message: {
        jobId: params.jobId,
        userId: job.user_id,
        jobType: job.job_type,
        payload: job.payload,
      },
      p_delay: delaySec,
    });

    await supabase
      .from("sync_jobs")
      .update({
        processing_status: "retry_scheduled",
        retry_count: retryCount,
        next_retry_at: nextRetryAt,
        error_message: errMessage,
      })
      .eq("id", params.jobId);
  } else {
    await supabase.rpc("pgmq_archive_job", {
      p_queue_name: params.queueName,
      p_msg_id: params.msgId,
    });

    await supabase
      .from("sync_jobs")
      .update({
        processing_status: "dead_letter",
        retry_count: retryCount,
        error_message: errMessage,
      })
      .eq("id", params.jobId);
  }
}
