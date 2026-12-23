import { describe, expect, it } from "vitest";
import {
  classifyFile,
  computeSha256,
  inspectZipBuffer,
  isUnsafeZipPath,
} from "@/lib/files/classifier";
import { packageProductFiles } from "@/lib/packaging/zip-packager";

describe("Intelligent File Classifier & ZIP Security", () => {
  it("classifies supported formats accurately", () => {
    expect(
      classifyFile({
        fileName: "botanical-poster.png",
        mimeType: "image/png",
        fileSize: 102400,
        folderPath: "/Wall Art",
      })
    ).toMatchObject({
      extension: "png",
      fileKind: "image",
      supported: true,
      suggestedCategory: "Printable Wall Art & Design",
    });

    expect(
      classifyFile({
        fileName: "annual-budget.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        fileSize: 45000,
        folderPath: "/Finance",
      })
    ).toMatchObject({
      extension: "xlsx",
      fileKind: "spreadsheet",
      supported: true,
      suggestedCategory: "Business & Finance Spreadsheets",
    });

    expect(
      classifyFile({
        fileName: "vector-icon.svg",
        mimeType: "image/svg+xml",
        fileSize: 8000,
      })
    ).toMatchObject({
      extension: "svg",
      fileKind: "design_asset",
      supported: true,
    });
  });

  it("blocks executable and macro-enabled files", () => {
    const res = classifyFile({
      fileName: "invoice-macro.xlsm",
      mimeType: "application/vnd.ms-excel.sheet.macroEnabled.12",
      fileSize: 2048,
    });
    expect(res.supported).toBe(false);
    expect(res.fileKind).toBe("unsupported");
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it("detects identical content via SHA-256 fingerprint", () => {
    const a = computeSha256(Buffer.from("etsyflow-digital-asset-v1"));
    const b = computeSha256(Buffer.from("etsyflow-digital-asset-v1"));
    const c = computeSha256(Buffer.from("etsyflow-digital-asset-v2"));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("detects unsafe ZIP traversal paths", () => {
    expect(isUnsafeZipPath("../etc/passwd")).toBe(true);
    expect(isUnsafeZipPath("/abs/path.txt")).toBe(true);
    expect(isUnsafeZipPath("C:\\windows\\system32\\cmd.exe")).toBe(true);
    expect(isUnsafeZipPath("prints/poster-1.png")).toBe(false);
  });

  it("validates generated ZIP archives with inspectZipBuffer", async () => {
    const parts = await packageProductFiles({
      baseSlug: "test-pack",
      files: [
        { fileName: "one.txt", buffer: Buffer.from("hello world") },
        { fileName: "two.txt", buffer: Buffer.from("second file") },
      ],
    });
    expect(parts).toHaveLength(1);
    const inspection = await inspectZipBuffer(parts[0].buffer);
    expect(inspection.valid).toBe(true);
    expect(inspection.entryCount).toBe(2);
  });
});
