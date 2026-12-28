import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors";
import { generateInstructionsPdf, packageProductFiles } from "@/lib/packaging/zip-packager";
import { generateProductPreviews } from "@/lib/previews/image-generator";
import { sha256Hex } from "@/lib/security/crypto";
import { logActivity } from "@/lib/activity";

export async function prepareProductAssets(userId: string, productId: string): Promise<{
  zipParts: number;
  previews: number;
}> {
  const supabase = createAdminSupabaseClient();
  if (!supabase) {
    throw new AppError("CONFIGURATION_MISSING", "Supabase admin client unavailable.");
  }

  const { data: product } = await supabase
    .from("products")
    .select("*")
    .eq("id", productId)
    .eq("user_id", userId)
    .single();

  if (!product) {
    throw new AppError("ETSY_VALIDATION_ERROR", "Product not found.");
  }

  const { data: sourceLinks } = await supabase
    .from("product_files")
    .select("*")
    .eq("product_id", productId)
    .eq("user_id", userId)
    .eq("role", "source");

  const sourceBuffers: Array<{ fileName: string; buffer: Buffer; mimeType: string }> = [];
  const sampleImageBuffers: Buffer[] = [];

  for (const link of sourceLinks ?? []) {
    if (!link.storage_path) continue;
    const { data: blob, error } = await supabase.storage
      .from(link.storage_bucket)
      .download(link.storage_path);
    if (error || !blob) continue;
    const buf = Buffer.from(await blob.arrayBuffer());
    sourceBuffers.push({ fileName: link.file_name, buffer: buf, mimeType: link.mime_type });
    if (link.mime_type.startsWith("image/") && sampleImageBuffers.length < 3) {
      sampleImageBuffers.push(buf);
    }
  }

  if (sourceBuffers.length === 0) {
    throw new AppError(
      "ETSY_VALIDATION_ERROR",
      "No downloaded source files available in storage to package."
    );
  }

  // 1. Package ZIP parts
  const slug = product.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50);
  const zipParts = await packageProductFiles({
    baseSlug: slug,
    files: sourceBuffers.map((s) => ({ fileName: s.fileName, buffer: s.buffer })),
  });

  for (const part of zipParts) {
    const path = `${userId}/${productId}/${part.fileName}`;
    await supabase.storage
      .from("product-packages")
      .upload(path, part.buffer, { contentType: "application/zip", upsert: true });

    await supabase.from("product_files").insert({
      user_id: userId,
      product_id: productId,
      role: "package_zip",
      file_name: part.fileName,
      mime_type: "application/zip",
      file_size: part.byteLength,
      storage_bucket: "product-packages",
      storage_path: path,
      part_number: part.partNumber,
      total_parts: part.totalParts,
      checksum_sha256: part.sha256,
      processing_status: "ready",
    });
  }

  // 2. Generate buyer instructions PDF
  const pdfBuf = await generateInstructionsPdf({
    productTitle: product.title,
    buyerInstructions:
      product.buyer_instructions || "Download and unzip the included files to begin.",
    includedFiles: sourceBuffers.map((s) => s.fileName),
  });
  const pdfPath = `${userId}/${productId}/instructions.pdf`;
  await supabase.storage
    .from("product-packages")
    .upload(pdfPath, pdfBuf, { contentType: "application/pdf", upsert: true });

  await supabase.from("product_files").insert({
    user_id: userId,
    product_id: productId,
    role: "instructions_pdf",
    file_name: "instructions.pdf",
    mime_type: "application/pdf",
    file_size: pdfBuf.byteLength,
    storage_bucket: "product-packages",
    storage_path: pdfPath,
    checksum_sha256: sha256Hex(pdfBuf),
    processing_status: "ready",
  });

  // 3. Generate preview images
  const previews = await generateProductPreviews({
    title: product.title,
    category: "Digital Download",
    whatsIncluded: Array.isArray(product.whats_included)
      ? (product.whats_included as string[])
      : sourceBuffers.map((s) => s.fileName),
    features: Array.isArray(product.features) ? (product.features as string[]) : [],
    sampleImageBuffers,
  });

  for (const prev of previews) {
    const imgPath = `${userId}/${productId}/preview-${prev.rank}-${prev.role}.png`;
    await supabase.storage
      .from("product-previews")
      .upload(imgPath, prev.buffer, { contentType: "image/png", upsert: true });

    await supabase.from("product_images").insert({
      user_id: userId,
      product_id: productId,
      image_role: prev.role,
      rank: prev.rank,
      storage_bucket: "product-previews",
      storage_path: imgPath,
      width: prev.width,
      height: prev.height,
      mime_type: "image/png",
      file_size: prev.buffer.byteLength,
      provider: "local-sharp",
      processing_status: "ready",
    });
  }

  await supabase
    .from("products")
    .update({ processing_status: "ready" })
    .eq("id", productId);

  await logActivity({
    userId,
    level: "success",
    category: "packaging",
    action: "product_prepared",
    message: `Prepared ${zipParts.length} ZIP part(s), instructions PDF, and ${previews.length} preview images for "${product.title}".`,
    resourceType: "product",
    resourceId: productId,
  });

  return {
    zipParts: zipParts.length,
    previews: previews.length,
  };
}
