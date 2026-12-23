import { createAdminSupabaseClient } from "@/lib/supabase/server";
import {
  completeQueueJob,
  enqueueJob,
  failQueueJob,
  QUEUE_NAMES,
  readQueueBatch,
  type QueueName,
} from "@/lib/queues/pgmq";
import {
  getValidGoogleAccessToken,
  listDriveFolderChildrenPage,
  streamDriveFileToStorage,
} from "@/lib/google/drive";
import { classifyFile } from "@/lib/files/classifier";
import { publishProductToEtsy } from "@/lib/publishing/engine";
import { getValidEtsySession, listShopReceipts } from "@/lib/etsy/client";

/**
 * Processes a bounded batch of jobs across PGMQ queues.
 * Safe for Vercel serverless execution limits.
 */
export async function processQueueWorkers(queuesToRun: QueueName[] = [...QUEUE_NAMES]) {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return { processed: 0, errors: 0 };

  let processed = 0;
  let errors = 0;

  for (const queueName of queuesToRun) {
    const batch = await readQueueBatch(queueName, 5, 120);
    for (const item of batch) {
      const { jobId, userId, payload } = item.message;

      // Respect per-user automation pause without losing queued work
      const { data: settings } = await supabase
        .from("app_settings")
        .select("automation_paused, publishing_paused")
        .eq("user_id", userId)
        .maybeSingle();

      if (settings?.automation_paused) {
        continue;
      }
      if (queueName === "etsy_publishing" && settings?.publishing_paused) {
        continue;
      }

      await supabase
        .from("sync_jobs")
        .update({
          processing_status: "processing",
          started_at: new Date().toISOString(),
          heartbeat_at: new Date().toISOString(),
        })
        .eq("id", jobId);

      try {
        await handleJob(queueName, userId, payload);
        await completeQueueJob(queueName, item.msg_id, jobId);
        processed++;
      } catch (err) {
        await failQueueJob({
          queueName,
          msgId: item.msg_id,
          jobId,
          error: err,
        });
        errors++;
      }
    }
  }

  return { processed, errors };
}

async function handleJob(
  queueName: QueueName,
  userId: string,
  payload: Record<string, unknown>
) {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return;

  switch (queueName) {
    case "drive_scan": {
      const driveSourceId = String(payload.driveSourceId);
      const folderId = String(payload.folderId);
      const folderPath = String(payload.folderPath ?? "/");
      const pageToken = payload.pageToken ? String(payload.pageToken) : undefined;

      const accessToken = await getValidGoogleAccessToken(userId);
      const page = await listDriveFolderChildrenPage({
        accessToken,
        folderId,
        pageToken,
        pageSize: 100,
      });

      for (const f of page.files) {
        if (f.mimeType === "application/vnd.google-apps.folder") {
          await enqueueJob({
            queueName: "drive_scan",
            userId,
            jobType: "scan_subfolder",
            payload: {
              driveSourceId,
              folderId: f.id,
              folderPath: `${folderPath.replace(/\/$/, "")}/${f.name}`,
            },
            idempotencyKey: `scan:${driveSourceId}:${f.id}`,
          });
          continue;
        }

        const classified = classifyFile({
          fileName: f.name,
          mimeType: f.mimeType,
          fileSize: Number(f.size ?? 0),
          folderPath,
        });

        const { data: fileRow } = await supabase
          .from("files")
          .upsert(
            {
              user_id: userId,
              drive_source_id: driveSourceId,
              drive_file_id: f.id,
              original_name: f.name,
              original_folder: folderPath,
              mime_type: f.mimeType,
              extension: classified.extension,
              file_size: Number(f.size ?? 0),
              drive_modified_at: f.modifiedTime ?? null,
              md5_checksum: f.md5Checksum ?? null,
              file_kind: classified.fileKind,
              suggested_category_name: classified.suggestedCategory,
              suitability_score: classified.suitabilityScore,
              processing_status: classified.supported ? "pending" : "unsupported",
            },
            { onConflict: "user_id,drive_file_id" }
          )
          .select("id")
          .single();

        if (fileRow && classified.supported) {
          await enqueueJob({
            queueName: "file_download",
            userId,
            jobType: "download_file",
            payload: {
              fileId: fileRow.id,
              driveFileId: f.id,
              fileName: f.name,
              mimeType: f.mimeType,
            },
            idempotencyKey: `dl:${userId}:${f.id}:${f.modifiedTime ?? "0"}`,
          });
        }
      }

      if (page.nextPageToken) {
        await enqueueJob({
          queueName: "drive_scan",
          userId,
          jobType: "scan_next_page",
          payload: {
            driveSourceId,
            folderId,
            folderPath,
            pageToken: page.nextPageToken,
          },
          idempotencyKey: `scan:${driveSourceId}:${folderId}:${page.nextPageToken}`,
        });
      }
      break;
    }

    case "file_download": {
      const fileId = String(payload.fileId);
      const driveFileId = String(payload.driveFileId);
      const fileName = String(payload.fileName);
      const mimeType = String(payload.mimeType);

      const accessToken = await getValidGoogleAccessToken(userId);
      const res = await streamDriveFileToStorage({
        accessToken,
        userId,
        driveFileId,
        fileName,
        mimeType,
      });

      // Check duplicate by SHA-256
      const { data: existingHash } = await supabase
        .from("file_hashes")
        .select("file_id")
        .eq("user_id", userId)
        .eq("sha256_hash", res.sha256)
        .neq("file_id", fileId)
        .maybeSingle();

      await supabase
        .from("files")
        .update({
          storage_path: res.storagePath,
          sha256_fingerprint: res.sha256,
          file_size: res.byteLength,
          is_duplicate: Boolean(existingHash),
          duplicate_of_file_id: existingHash?.file_id ?? null,
          processing_status: existingHash ? "duplicate" : "downloaded",
        })
        .eq("id", fileId);

      await supabase.from("file_hashes").upsert(
        {
          user_id: userId,
          file_id: fileId,
          sha256_hash: res.sha256,
          file_size: res.byteLength,
        },
        { onConflict: "file_id" }
      );
      break;
    }

    case "etsy_publishing": {
      const productId = String(payload.productId);
      const activate = Boolean(payload.activate ?? false);
      await publishProductToEtsy({ userId, productId, activate });
      break;
    }

    case "order_sync": {
      const session = await getValidEtsySession(userId);
      const receipts = await listShopReceipts({
        accessToken: session.accessToken,
        shopId: session.shopId,
        limit: 50,
      });

      for (const r of receipts.results) {
        const grossCents = Math.round(
          (r.grandtotal.amount / (r.grandtotal.divisor || 100)) * 100
        );
        const estFees = Math.round(grossCents * 0.095) + 45;
        const { data: orderRow } = await supabase
          .from("orders")
          .upsert(
            {
              user_id: userId,
              etsy_receipt_id: r.receipt_id,
              etsy_shop_id: session.shopId,
              order_status: r.status,
              purchased_at: new Date(r.created_timestamp * 1000).toISOString(),
              gross_amount_cents: grossCents,
              estimated_fees_cents: estFees,
              net_revenue_cents: Math.max(0, grossCents - estFees),
              currency: r.grandtotal.currency_code,
              is_paid: r.is_paid,
            },
            { onConflict: "user_id,etsy_receipt_id" }
          )
          .select("id")
          .single();

        if (orderRow) {
          for (const tx of r.transactions ?? []) {
            const txCents = Math.round((tx.price.amount / (tx.price.divisor || 100)) * 100);
            await supabase.from("order_items").upsert(
              {
                user_id: userId,
                order_id: orderRow.id,
                etsy_transaction_id: tx.transaction_id,
                etsy_listing_id: tx.listing_id,
                title: tx.title,
                quantity: tx.quantity,
                price_cents: txCents,
                currency: tx.price.currency_code,
              },
              { onConflict: "user_id,etsy_transaction_id" }
            );
          }
        }
      }
      break;
    }

    default:
      // file_analysis, duplicate_detection, bundle_generation, ai_generation, preview_generation, package_generation
      break;
  }
}
