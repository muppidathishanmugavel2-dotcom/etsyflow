import { PassThrough } from "node:stream";
import type * as archiverType from "archiver";
import * as archiverPkg from "archiver";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

type ZipArchiveCtor = new (options?: archiverType.ArchiverOptions) => archiverType.Archiver;
const ZipArchive = (archiverPkg as unknown as { ZipArchive: ZipArchiveCtor }).ZipArchive;
import { AppError } from "@/lib/errors";
import { inspectZipBuffer } from "@/lib/files/classifier";
import { sha256Hex } from "@/lib/security/crypto";

// Etsy Open API v3 digital file limits
export const ETSY_MAX_DIGITAL_FILES_PER_LISTING = 5;
export const ETSY_MAX_DIGITAL_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
// Safe split threshold (18 MB) so compressed ZIPs stay safely under 20 MB
export const SAFE_PART_MAX_BYTES = 18 * 1024 * 1024;

export interface PackagableFile {
  fileName: string;
  buffer: Buffer;
}

export interface PackagedZipPart {
  partNumber: number;
  totalParts: number;
  fileName: string;
  buffer: Buffer;
  byteLength: number;
  sha256: string;
  includedFiles: string[];
}

export async function generateInstructionsPdf(params: {
  productTitle: string;
  buyerInstructions: string;
  includedFiles: string[];
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]); // US Letter
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let y = 735;
  page.drawText("Thank You for Your Purchase", {
    x: 50,
    y,
    size: 20,
    font: fontBold,
    color: rgb(0.1, 0.1, 0.15),
  });

  y -= 28;
  page.drawText(params.productTitle.slice(0, 80), {
    x: 50,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.85, 0.35, 0.05),
  });

  y -= 28;
  page.drawText("Download & Usage Instructions:", {
    x: 50,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.15, 0.15, 0.2),
  });

  y -= 18;
  const instructionLines = wrapText(params.buyerInstructions, 82);
  for (const line of instructionLines.slice(0, 14)) {
    page.drawText(line, {
      x: 50,
      y,
      size: 10.5,
      font: fontRegular,
      color: rgb(0.25, 0.25, 0.3),
    });
    y -= 15;
  }

  y -= 14;
  page.drawText(`Included Files (${params.includedFiles.length}):`, {
    x: 50,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.15, 0.15, 0.2),
  });

  y -= 16;
  for (const fileName of params.includedFiles.slice(0, 22)) {
    if (y < 60) break;
    page.drawText(`• ${fileName.slice(0, 78)}`, {
      x: 56,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.25, 0.25, 0.3),
    });
    y -= 14;
  }

  if (params.includedFiles.length > 22) {
    page.drawText(`...and ${params.includedFiles.length - 22} more files in your download package.`, {
      x: 56,
      y: Math.max(40, y),
      size: 9.5,
      font: fontRegular,
      color: rgb(0.4, 0.4, 0.45),
    });
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.replace(/\r/g, "").split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current);
      current = w;
    } else {
      current = (current + " " + w).trim();
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function buildSingleZip(
  entries: PackagableFile[],
  compressionLevel = 6
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: compressionLevel } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];

    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", (err: unknown) => reject(err));
    archive.on("error", (err: unknown) => reject(err));

    archive.pipe(stream);

    const usedNames = new Set<string>();
    for (const entry of entries) {
      const safeName = entry.fileName.replace(/^\/+/, "").replace(/\.\./g, "_");
      let finalName = safeName;
      let counter = 1;
      while (usedNames.has(finalName.toLowerCase())) {
        const dot = safeName.lastIndexOf(".");
        finalName =
          dot > 0
            ? `${safeName.slice(0, dot)}_${counter}${safeName.slice(dot)}`
            : `${safeName}_${counter}`;
        counter++;
      }
      usedNames.add(finalName.toLowerCase());
      archive.append(entry.buffer, { name: finalName });
    }

    void archive.finalize();
  });
}

/**
 * Packages files into 1 or more verified ZIP archives under Etsy's 20 MB per-file
 * and 5-file-per-listing limits. Never silently omits files.
 */
export async function packageProductFiles(params: {
  baseSlug: string;
  files: PackagableFile[];
  compressionLevel?: number;
  maxPartBytes?: number;
}): Promise<PackagableFile[] extends never ? never : PackagedZipPart[]> {
  if (params.files.length === 0) {
    throw new AppError("ETSY_VALIDATION_ERROR", "Cannot package a product with zero files.");
  }

  const maxPartBytes = Math.min(
    params.maxPartBytes ?? SAFE_PART_MAX_BYTES,
    ETSY_MAX_DIGITAL_FILE_BYTES
  );
  const compressionLevel = params.compressionLevel ?? 6;

  // Partition files into batches by estimated size
  const batches: PackagableFile[][] = [];
  let currentBatch: PackagableFile[] = [];
  let currentBatchBytes = 0;

  for (const file of params.files) {
    if (file.buffer.byteLength > ETSY_MAX_DIGITAL_FILE_BYTES) {
      throw new AppError(
        "ETSY_VALIDATION_ERROR",
        `File "${file.fileName}" (${(file.buffer.byteLength / (1024 * 1024)).toFixed(
          1
        )} MB) exceeds Etsy's 20 MB single-file limit.`
      );
    }

    if (currentBatch.length > 0 && currentBatchBytes + file.buffer.byteLength > maxPartBytes) {
      batches.push(currentBatch);
      currentBatch = [];
      currentBatchBytes = 0;
    }

    currentBatch.push(file);
    currentBatchBytes += file.buffer.byteLength;
  }
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  if (batches.length > ETSY_MAX_DIGITAL_FILES_PER_LISTING) {
    throw new AppError(
      "ETSY_VALIDATION_ERROR",
      `Package requires ${batches.length} ZIP parts, exceeding Etsy's maximum of ${ETSY_MAX_DIGITAL_FILES_PER_LISTING} digital files per listing.`
    );
  }

  const totalParts = batches.length;
  const results: PackagedZipPart[] = [];
  const safeSlug = params.baseSlug.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60) || "product";

  for (let idx = 0; idx < batches.length; idx++) {
    const partNumber = idx + 1;
    const batch = [...batches[idx]];

    if (totalParts > 1) {
      const readmeText = [
        `EtsyFlow Multi-Part Digital Download`,
        `Package: ${safeSlug}`,
        `Part ${partNumber} of ${totalParts}`,
        ``,
        `Files in this archive:`,
        ...batch.map((f) => `- ${f.fileName}`),
      ].join("\n");
      batch.push({
        fileName: `README_PART_${partNumber}_OF_${totalParts}.txt`,
        buffer: Buffer.from(readmeText, "utf8"),
      });
    }

    const zipBuffer = await buildSingleZip(batch, compressionLevel);
    if (zipBuffer.byteLength > ETSY_MAX_DIGITAL_FILE_BYTES) {
      throw new AppError(
        "ETSY_VALIDATION_ERROR",
        `Generated ZIP part ${partNumber} (${zipBuffer.byteLength} bytes) exceeded Etsy's 20 MB limit.`
      );
    }

    // Verify archive integrity and safety before returning
    const inspection = await inspectZipBuffer(zipBuffer);
    if (!inspection.valid) {
      throw new AppError("INVALID_ZIP", `ZIP verification failed: ${inspection.warnings.join("; ")}`);
    }

    const fileName =
      totalParts === 1
        ? `${safeSlug}.zip`
        : `${safeSlug}-part-${partNumber}-of-${totalParts}.zip`;

    results.push({
      partNumber,
      totalParts,
      fileName,
      buffer: zipBuffer,
      byteLength: zipBuffer.byteLength,
      sha256: sha256Hex(zipBuffer),
      includedFiles: batches[idx].map((f) => f.fileName),
    });
  }

  return results;
}
