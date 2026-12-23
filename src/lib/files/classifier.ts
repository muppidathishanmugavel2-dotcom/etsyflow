import path from "node:path";
import yauzl from "yauzl";
import { sha256Hex } from "@/lib/security/crypto";
import { AppError } from "@/lib/errors";

export type FileKind =
  | "image"
  | "document"
  | "spreadsheet"
  | "archive"
  | "design_asset"
  | "unsupported";

export interface ClassificationResult {
  extension: string;
  fileKind: FileKind;
  supported: boolean;
  suggestedCategory: string;
  suitabilityScore: number;
  warnings: string[];
}

export interface ZipInspectionResult {
  valid: boolean;
  entryCount: number;
  totalUncompressedBytes: number;
  compressedBytes: number;
  entries: Array<{ fileName: string; uncompressedSize: number; compressedSize: number }>;
  warnings: string[];
}

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "svg"]);
const DOCUMENT_EXTS = new Set(["pdf", "doc", "docx", "txt", "rtf"]);
const SPREADSHEET_EXTS = new Set(["xls", "xlsx", "csv", "ods"]);
const ARCHIVE_EXTS = new Set(["zip"]);

const DANGEROUS_EXTS = new Set([
  "exe", "bat", "cmd", "ps1", "sh", "vbs", "js", "jse", "wsf",
  "scr", "dll", "msi", "com", "pif", "xlsm", "docm", "pptm",
]);

const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_ZIP_COMPRESSION_RATIO = 100;

export function getFileExtension(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase().replace(/^\./, "");
  return ext;
}

export function classifyFile(params: {
  fileName: string;
  mimeType: string;
  fileSize: number;
  folderPath?: string;
}): ClassificationResult {
  const ext = getFileExtension(params.fileName);
  const warnings: string[] = [];

  if (DANGEROUS_EXTS.has(ext)) {
    return {
      extension: ext,
      fileKind: "unsupported",
      supported: false,
      suggestedCategory: "Quarantined",
      suitabilityScore: 0,
      warnings: [`Executable or macro-enabled extension .${ext} is blocked for safety.`],
    };
  }

  let fileKind: FileKind = "unsupported";
  let supported = false;

  if (IMAGE_EXTS.has(ext)) {
    fileKind = ext === "svg" ? "design_asset" : "image";
    supported = true;
  } else if (DOCUMENT_EXTS.has(ext)) {
    fileKind = "document";
    supported = true;
  } else if (SPREADSHEET_EXTS.has(ext)) {
    fileKind = "spreadsheet";
    supported = true;
  } else if (ARCHIVE_EXTS.has(ext)) {
    fileKind = "archive";
    supported = true;
  }

  if (params.fileSize === 0) {
    warnings.push("File is empty (0 bytes).");
  }

  const context = `${params.folderPath ?? ""} ${params.fileName}`.toLowerCase();
  const suggestedCategory = inferCategoryFromContext(context, fileKind);

  let suitabilityScore = supported ? 0.72 : 0.1;
  if (supported && params.fileSize > 1024) suitabilityScore += 0.1;
  if (context.includes("template") || context.includes("planner") || context.includes("printable")) {
    suitabilityScore += 0.12;
  }
  if (warnings.length > 0) suitabilityScore = Math.max(0.1, suitabilityScore - 0.3);
  suitabilityScore = Math.min(0.99, Number(suitabilityScore.toFixed(3)));

  return {
    extension: ext,
    fileKind,
    supported,
    suggestedCategory,
    suitabilityScore,
    warnings,
  };
}

function inferCategoryFromContext(context: string, kind: FileKind): string {
  if (kind === "spreadsheet" || /excel|sheet|spreadsheet|accounting|invoice|kpi|dashboard|finance/.test(context)) {
    return "Business & Finance Spreadsheets";
  }
  if (/wall\s*art|poster|print|illustration|clipart|svg/.test(context)) {
    return "Printable Wall Art & Design";
  }
  if (/planner|journal|calendar|tracker|habit|budget/.test(context)) {
    return "Planners & Organizers";
  }
  if (/social|instagram|pinterest|tiktok|canva|story|post/.test(context)) {
    return "Social Media Templates";
  }
  if (/worksheet|study|flashcard|education|kids|school/.test(context)) {
    return "Educational Worksheets";
  }
  if (/photo|lightroom|preset|stock|portrait/.test(context)) {
    return "Photography & Stock Assets";
  }
  if (kind === "document") return "Digital Guides & Templates";
  if (kind === "image" || kind === "design_asset") return "Digital Graphics & Art";
  if (kind === "archive") return "Digital Asset Bundles";
  return "Uncategorized";
}

export function computeSha256(buffer: Buffer): string {
  return sha256Hex(buffer);
}

export function isUnsafeZipPath(entryName: string): boolean {
  if (!entryName || entryName.startsWith("/") || entryName.startsWith("\\")) return true;
  if (/^[a-zA-Z]:/.test(entryName)) return true;
  const normalized = entryName.replace(/\\/g, "/");
  const segments = normalized.split("/");
  return segments.some((seg) => seg === "..");
}

export async function inspectZipBuffer(buffer: Buffer): Promise<ZipInspectionResult> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        return reject(
          new AppError("INVALID_ZIP", "Unable to open ZIP archive.", { cause: err })
        );
      }

      const entries: ZipInspectionResult["entries"] = [];
      const warnings: string[] = [];
      let totalUncompressedBytes = 0;
      let aborted = false;

      zipfile.readEntry();

      zipfile.on("entry", (entry) => {
        if (aborted) return;

        if (entries.length >= MAX_ZIP_ENTRIES) {
          aborted = true;
          zipfile.close();
          return reject(
            new AppError("INVALID_ZIP", `ZIP exceeds maximum entry limit (${MAX_ZIP_ENTRIES}).`)
          );
        }

        if (isUnsafeZipPath(entry.fileName)) {
          aborted = true;
          zipfile.close();
          return reject(
            new AppError("INVALID_ZIP", `Path traversal detected in ZIP entry: ${entry.fileName}`)
          );
        }

        totalUncompressedBytes += entry.uncompressedSize;
        if (totalUncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
          aborted = true;
          zipfile.close();
          return reject(
            new AppError("INVALID_ZIP", "ZIP archive exceeds maximum uncompressed size (500 MB).")
          );
        }

        if (
          entry.compressedSize > 0 &&
          entry.uncompressedSize / entry.compressedSize > MAX_ZIP_COMPRESSION_RATIO &&
          entry.uncompressedSize > 10 * 1024 * 1024
        ) {
          aborted = true;
          zipfile.close();
          return reject(
            new AppError("INVALID_ZIP", "Potential ZIP bomb detected (excessive compression ratio).")
          );
        }

        const ext = getFileExtension(entry.fileName);
        if (ext && DANGEROUS_EXTS.has(ext)) {
          warnings.push(`Blocked potentially unsafe file inside ZIP: ${entry.fileName}`);
        }

        entries.push({
          fileName: entry.fileName,
          uncompressedSize: entry.uncompressedSize,
          compressedSize: entry.compressedSize,
        });

        zipfile.readEntry();
      });

      zipfile.on("end", () => {
        if (!aborted) {
          resolve({
            valid: warnings.length === 0,
            entryCount: entries.length,
            totalUncompressedBytes,
            compressedBytes: buffer.byteLength,
            entries,
            warnings,
          });
        }
      });

      zipfile.on("error", (zipErr) => {
        if (!aborted) {
          aborted = true;
          reject(new AppError("INVALID_ZIP", "Corrupt ZIP archive.", { cause: zipErr }));
        }
      });
    });
  });
}
