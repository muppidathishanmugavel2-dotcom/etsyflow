import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";
import { logActivity } from "@/lib/activity";
import { validateProductForPublishing } from "@/lib/validation/product-validator";
import { validateEtsyDraftPayload } from "@/lib/etsy/payload-validator";
import {
  createDraftDigitalListing,
  getValidEtsySession,
  updateEtsyListing,
  uploadListingDigitalFile,
  uploadListingImage,
} from "@/lib/etsy/client";

export async function publishProductToEtsy(params: {
  userId: string;
  productId: string;
  activate?: boolean;
}): Promise<{ etsyListingId: number | null; state: string; sandbox: boolean }> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase admin client unavailable.");
  }

  const env = getServerEnv();

  const [{ data: settings }, { data: profile }, { data: product }] = await Promise.all([
    supabase.from("app_settings").select("*").eq("user_id", params.userId).maybeSingle(),
    supabase.from("profiles").select("seller_rights_confirmed").eq("id", params.userId).maybeSingle(),
    supabase.from("products").select("*").eq("id", params.productId).eq("user_id", params.userId).single(),
  ]);

  if (!product) {
    throw new AppError("ETSY_VALIDATION_ERROR", "Product not found.");
  }

  const isSandbox = env.ETSY_SANDBOX_MODE || (settings?.sandbox_mode ?? true);
  if (settings?.publishing_paused) {
    throw new AppError("ETSY_VALIDATION_ERROR", "Publishing is currently paused in Automation settings.");
  }

  // Enforce daily publishing limit
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const { count: publishedToday } = await supabase
    .from("etsy_listings")
    .select("*", { count: "exact", head: true })
    .eq("user_id", params.userId)
    .gte("created_at", todayStart.toISOString());

  const dailyLimit = settings?.daily_publishing_limit ?? 10;
  if ((publishedToday ?? 0) >= dailyLimit) {
    throw new AppError(
      "ETSY_RATE_LIMIT",
      `Daily publishing limit (${dailyLimit}) reached. Remaining items will publish tomorrow.`
    );
  }

  // Load source files, prepared packages, and preview images
  const { data: productFiles } = await supabase
    .from("product_files")
    .select("*, files:source_file_id(file_kind, processing_status, ownership_status, is_duplicate)")
    .eq("product_id", product.id)
    .eq("user_id", params.userId);

  const { data: productImages } = await supabase
    .from("product_images")
    .select("*")
    .eq("product_id", product.id)
    .eq("user_id", params.userId)
    .order("rank", { ascending: true });

  const sourceFiles = (productFiles ?? [])
    .filter((pf) => pf.role === "source" && pf.files)
    .map((pf) => {
      const f = pf.files as {
        file_kind: string;
        processing_status: string;
        ownership_status: string;
        is_duplicate: boolean;
      };
      return {
        fileKind: f.file_kind,
        processingStatus: f.processing_status,
        ownershipStatus: f.ownership_status,
        isDuplicate: f.is_duplicate,
      };
    });

  const packagedFiles = (productFiles ?? []).filter(
    (pf) => pf.role === "package_zip" || pf.role === "instructions_pdf"
  );

  const isInr = product.currency === "INR";
  const effectiveMaxPriceCents =
    isInr && (settings?.max_price_cents ?? 9900) <= 9900
      ? 1_000_000
      : settings?.max_price_cents;

  const report = validateProductForPublishing({
    title: product.seo_title || product.title,
    description: product.description || "",
    etsyTags: Array.isArray(product.etsy_tags) ? (product.etsy_tags as string[]) : [],
    priceCents: product.price_cents,
    minPriceCents: isInr ? Math.max(1800, settings?.min_price_cents ?? 1800) : settings?.min_price_cents,
    maxPriceCents: effectiveMaxPriceCents,
    aiConfidence: product.ai_confidence,
    minAiConfidence: settings?.min_ai_confidence,
    ownershipVerified: product.ownership_verified,
    sellerRightsConfirmed: profile?.seller_rights_confirmed ?? false,
    sourceFiles,
    packagedFilesCount: packagedFiles.length,
    previewImagesCount: (productImages ?? []).length,
  });

  if (report.status !== "valid") {
    await supabase
      .from("products")
      .update({
        validation_status: report.status,
        validation_issues: report.issues,
        processing_status: report.status === "quarantined" ? "quarantined" : "failed",
        error_message: report.issues.join("; "),
      })
      .eq("id", product.id);

    throw new AppError("ETSY_VALIDATION_ERROR", report.issues.join("; "));
  }

  const draftPayloadCheck = validateEtsyDraftPayload({
    title: product.seo_title || product.title,
    description: product.description || "",
    price: Number((product.price_cents / 100).toFixed(2)),
    quantity: 999,
    who_made: "i_did",
    when_made: "2020_2026",
    taxonomy_id: product.etsy_taxonomy_id || 2078, // Digital prints / downloads fallback
    type: "download",
    tags: Array.isArray(product.etsy_tags) ? (product.etsy_tags as string[]) : [],
    should_auto_renew: false,
    is_supply: false,
  });

  if (!draftPayloadCheck.valid || !draftPayloadCheck.data) {
    throw new AppError("ETSY_VALIDATION_ERROR", draftPayloadCheck.errors.join("; "));
  }

  if (isSandbox) {
    await supabase
      .from("products")
      .update({
        validation_status: "valid",
        validation_issues: [],
        error_message: null,
      })
      .eq("id", product.id);

    await logActivity({
      userId: params.userId,
      level: "info",
      category: "publishing",
      action: "sandbox_publish_blocked",
      message: `Sandbox mode prevented live Etsy publish for "${product.title}". All pre-flight checks passed.`,
      resourceType: "product",
      resourceId: product.id,
    });
    return { etsyListingId: null, state: "sandbox_validated", sandbox: true };
  }

  const etsySession = await getValidEtsySession(params.userId);
  const effectiveCurrency = etsySession.currency || product.currency;

  // Step A: Create draft digital listing
  const draft = await createDraftDigitalListing({
    accessToken: etsySession.accessToken,
    shopId: etsySession.shopId,
    payload: draftPayloadCheck.data,
  });

  // Step B: Upload listing images
  for (const img of productImages ?? []) {
    const { data: blob, error: dlErr } = await supabase.storage
      .from(img.storage_bucket)
      .download(img.storage_path);
    if (dlErr || !blob) {
      throw new AppError("PREVIEW_FAILED", `Missing preview image: ${img.storage_path}`);
    }
    const buf = Buffer.from(await blob.arrayBuffer());
    const uploadedImg = await uploadListingImage({
      accessToken: etsySession.accessToken,
      shopId: etsySession.shopId,
      listingId: draft.listing_id,
      imageBuffer: buf,
      fileName: `preview-${img.rank}.png`,
      rank: img.rank,
    });
    await supabase
      .from("product_images")
      .update({ etsy_image_id: uploadedImg.listing_image_id, processing_status: "uploaded" })
      .eq("id", img.id);
  }

  // Step C: Upload digital product files
  let rank = 1;
  for (const pf of packagedFiles) {
    if (!pf.storage_path) continue;
    const { data: blob, error: dlErr } = await supabase.storage
      .from(pf.storage_bucket)
      .download(pf.storage_path);
    if (dlErr || !blob) {
      throw new AppError("ETSY_VALIDATION_ERROR", `Missing digital package: ${pf.file_name}`);
    }
    const buf = Buffer.from(await blob.arrayBuffer());
    await uploadListingDigitalFile({
      accessToken: etsySession.accessToken,
      shopId: etsySession.shopId,
      listingId: draft.listing_id,
      fileBuffer: buf,
      fileName: pf.file_name,
      rank: rank++,
    });
    await supabase
      .from("product_files")
      .update({ processing_status: "uploaded" })
      .eq("id", pf.id);
  }

  // Step D & E: Publish listing if requested and test publication is completed
  let finalState = draft.state;
  const shouldActivate = Boolean(params.activate);
  if (shouldActivate) {
    const updated = await updateEtsyListing({
      accessToken: etsySession.accessToken,
      shopId: etsySession.shopId,
      listingId: draft.listing_id,
      updates: { state: "active", type: "download" },
    });
    finalState = updated.state;
  }

  await supabase.from("etsy_listings").upsert(
    {
      user_id: params.userId,
      product_id: product.id,
      etsy_listing_id: draft.listing_id,
      etsy_shop_id: etsySession.shopId,
      title: draftPayloadCheck.data.title,
      state: finalState,
      listing_type: "download",
      price_cents: product.price_cents,
      currency: effectiveCurrency,
      url: draft.url ?? null,
      last_synced_at: new Date().toISOString(),
    },
    { onConflict: "user_id,etsy_listing_id" }
  );

  await supabase
    .from("products")
    .update({
      processing_status: finalState === "active" ? "published" : "ready",
      validation_status: "valid",
      error_message: null,
    })
    .eq("id", product.id);

  await logActivity({
    userId: params.userId,
    level: "success",
    category: "publishing",
    action: "etsy_listing_created",
    message: `Etsy listing #${draft.listing_id} (${finalState}) created for "${product.title}".`,
    resourceType: "product",
    resourceId: product.id,
  });

  return { etsyListingId: draft.listing_id, state: finalState, sandbox: false };
}
