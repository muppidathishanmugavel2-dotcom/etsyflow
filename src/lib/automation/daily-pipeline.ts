import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import { processQueueWorkers } from "@/lib/queues/worker";
import { generateProductFromFiles } from "@/lib/ai/product-generator";
import { prepareProductAssets } from "@/lib/packaging/prepare-product";
import { publishProductToEtsy } from "@/lib/publishing/engine";
import { logActivity } from "@/lib/activity";

export async function runDailyAutoDraftPipeline(userId: string): Promise<{
  jobsProcessed: number;
  draftsCreated: number;
  errors: number;
}> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) return { jobsProcessed: 0, draftsCreated: 0, errors: 0 };

  const env = getServerEnv();
  const [{ data: settings }, { data: profile }, { data: etsyConn }] = await Promise.all([
    supabase.from("app_settings").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("seller_rights_confirmed").eq("id", userId).maybeSingle(),
    supabase
      .from("integrations")
      .select("metadata, status")
      .eq("user_id", userId)
      .eq("provider", "etsy")
      .maybeSingle(),
  ]);

  if (settings?.automation_paused) {
    return { jobsProcessed: 0, draftsCreated: 0, errors: 0 };
  }

  // 1. Run bounded scan + download worker passes
  let jobsProcessed = 0;
  let errors = 0;
  for (let pass = 0; pass < 4; pass++) {
    const res = await processQueueWorkers(["drive_scan", "file_download"]);
    jobsProcessed += res.processed;
    errors += res.errors;
    if (res.processed === 0) break;
  }

  if (!settings?.auto_process_new_files) {
    return { jobsProcessed, draftsCreated: 0, errors };
  }

  // 2. Find downloaded, non-duplicate, supported files not yet assigned to any product
  const [{ data: allFiles }, { data: linkedFiles }] = await Promise.all([
    supabase
      .from("files")
      .select("*")
      .eq("user_id", userId)
      .not("storage_path", "is", null)
      .eq("is_duplicate", false)
      .neq("file_kind", "unsupported")
      .order("created_at", { ascending: true })
      .limit(500),
    supabase
      .from("product_files")
      .select("source_file_id")
      .eq("user_id", userId)
      .eq("role", "source")
      .not("source_file_id", "is", null),
  ]);

  const usedIds = new Set((linkedFiles ?? []).map((l) => l.source_file_id as string));
  const unassigned = (allFiles ?? []).filter((f) => !usedIds.has(f.id));
  if (unassigned.length === 0) {
    return { jobsProcessed, draftsCreated: 0, errors };
  }

  // Group unassigned files by subfolder so each folder becomes a coherent draft product
  const byFolder = new Map<string, typeof unassigned>();
  for (const f of unassigned) {
    const folder = f.original_folder || "/";
    const list = byFolder.get(folder) ?? [];
    list.push(f);
    byFolder.set(folder, list);
  }

  const etsyCurrency = (etsyConn?.metadata as { currency?: string } | null)?.currency;
  const effectiveCurrency = etsyCurrency || settings?.default_currency || "USD";
  const effectiveModel =
    settings?.ai_provider === env.AI_PROVIDER && settings?.ai_model
      ? settings.ai_model
      : env.AI_MODEL;

  let draftsCreated = 0;
  // Cap at 3 new draft products per cron invocation to stay well inside Vercel limits
  const folderEntries = Array.from(byFolder.entries()).slice(0, 3);

  for (const [, folderFiles] of folderEntries) {
    try {
      const batch = folderFiles.slice(0, 50);
      const generated = await generateProductFromFiles({
        userId,
        files: batch.map((f) => ({
          id: f.id,
          originalName: f.original_name,
          originalFolder: f.original_folder,
          mimeType: f.mime_type,
          extension: f.extension,
          fileSize: f.file_size,
          fileKind: f.file_kind,
        })),
        currency: effectiveCurrency,
        model: effectiveModel,
        temperature: settings?.ai_temperature,
        maxTokens: settings?.ai_max_tokens,
      });

      const { data: product, error: prodErr } = await supabase
        .from("products")
        .insert({
          user_id: userId,
          title: generated.title,
          description: generated.description,
          features: generated.features,
          whats_included: generated.whatsIncluded,
          buyer_instructions: generated.buyerInstructions,
          target_audience: generated.targetAudience,
          seo_title: generated.seoTitle,
          seo_keywords: generated.seoKeywords,
          etsy_tags: generated.etsyTags,
          price_cents: generated.suggestedPriceCents,
          currency: effectiveCurrency,
          ai_confidence: generated.confidence,
          ownership_verified: profile?.seller_rights_confirmed ?? false,
          processing_status: "draft",
        })
        .select("*")
        .single();

      if (prodErr || !product) {
        errors++;
        continue;
      }

      await supabase.from("product_files").insert(
        batch.map((f) => ({
          user_id: userId,
          product_id: product.id,
          source_file_id: f.id,
          role: "source",
          file_name: f.original_name,
          mime_type: f.mime_type,
          file_size: f.file_size,
          storage_bucket: f.storage_bucket,
          storage_path: f.storage_path,
          processing_status: "ready",
        }))
      );

      await prepareProductAssets(userId, product.id);

      if (etsyConn?.status === "connected" && !settings?.publishing_paused) {
        await publishProductToEtsy({
          userId,
          productId: product.id,
          activate: false, // Always create free Etsy Draft for user's daily approval
        });
      }

      draftsCreated++;
    } catch (err) {
      errors++;
      await logActivity({
        userId,
        level: "error",
        category: "automation",
        action: "daily_auto_draft_error",
        message: err instanceof Error ? err.message : "Daily auto-draft failed.",
      });
    }
  }

  return { jobsProcessed, draftsCreated, errors };
}
