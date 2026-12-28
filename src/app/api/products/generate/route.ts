import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { generateProductFromFiles } from "@/lib/ai/product-generator";
import { toErrorResponse } from "@/lib/errors";
import { logActivity } from "@/lib/activity";

const generateSchema = z.object({
  fileIds: z.array(z.string().uuid()).min(1).max(100),
  ownershipVerified: z.boolean().default(false),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = generateSchema.parse(await request.json());

    const supabase = createAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const { data: files, error } = await supabase
      .from("files")
      .select("*")
      .eq("user_id", user.id)
      .in("id", body.fileIds);

    if (error || !files || files.length === 0) {
      return NextResponse.json({ error: "No matching files found" }, { status: 404 });
    }

    const env = getServerEnv();
    const [{ data: settings }, { data: etsyConn }] = await Promise.all([
      supabase.from("app_settings").select("*").eq("user_id", user.id).maybeSingle(),
      supabase
        .from("integrations")
        .select("metadata")
        .eq("user_id", user.id)
        .eq("provider", "etsy")
        .maybeSingle(),
    ]);

    const etsyCurrency = (etsyConn?.metadata as { currency?: string } | null)?.currency;
    const effectiveCurrency = etsyCurrency || settings?.default_currency || "USD";

    const effectiveModel =
      settings?.ai_provider === env.AI_PROVIDER && settings?.ai_model
        ? settings.ai_model
        : env.AI_MODEL;

    const generated = await generateProductFromFiles({
      userId: user.id,
      files: files.map((f) => ({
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
        user_id: user.id,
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
        ownership_verified: body.ownershipVerified,
        processing_status: "draft",
      })
      .select("*")
      .single();

    if (prodErr || !product) {
      return NextResponse.json({ error: prodErr?.message ?? "Failed to create product" }, { status: 500 });
    }

    await supabase.from("product_files").insert(
      files.map((f) => ({
        user_id: user.id,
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

    await logActivity({
      userId: user.id,
      level: "success",
      category: "ai",
      action: "product_generated",
      message: `Generated digital product "${product.title}" from ${files.length} file(s).`,
      resourceType: "product",
      resourceId: product.id,
    });

    return NextResponse.json({ ok: true, product });
  } catch (err) {
    const res = toErrorResponse(err);
    return NextResponse.json(res.body, { status: res.status });
  }
}
