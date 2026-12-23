import { describe, expect, it, vi } from "vitest";
import { generateInstructionsPdf, packageProductFiles } from "@/lib/packaging/zip-packager";
import { validateEtsyDraftPayload } from "@/lib/etsy/payload-validator";
import { listDriveFolderChildrenPage } from "@/lib/google/drive";
import { createDraftDigitalListing } from "@/lib/etsy/client";

describe("Packaging & Mocked API Integrations", () => {
  it("splits oversized packages into numbered ZIP parts with README", async () => {
    const bufA = Buffer.alloc(600_000, 65);
    const bufB = Buffer.alloc(600_000, 66);
    const parts = await packageProductFiles({
      baseSlug: "large-bundle",
      files: [
        { fileName: "a.bin", buffer: bufA },
        { fileName: "b.bin", buffer: bufB },
      ],
      maxPartBytes: 700_000,
    });

    expect(parts.length).toBe(2);
    expect(parts[0].fileName).toContain("part-1-of-2");
    expect(parts[1].fileName).toContain("part-2-of-2");
  });

  it("generates a valid PDF instruction sheet", async () => {
    const pdf = await generateInstructionsPdf({
      productTitle: "Budget Planner 2026",
      buyerInstructions: "Open the XLSX file in Excel or Google Sheets.",
      includedFiles: ["budget.xlsx", "guide.pdf"],
    });
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
  });

  it("validates Etsy digital draft listing payload", () => {
    const ok = validateEtsyDraftPayload({
      title: "Printable Daily Planner PDF",
      description: "Instant digital download daily planner in US Letter and A4 sizes.",
      price: 5.99,
      quantity: 999,
      taxonomy_id: 2078,
      type: "download",
      tags: ["daily planner", "printable pdf"],
    });
    expect(ok.valid).toBe(true);

    const bad = validateEtsyDraftPayload({
      title: "X",
      description: "Short",
      price: -5,
      taxonomy_id: 2078,
      type: "physical",
      tags: [],
    });
    expect(bad.valid).toBe(false);
  });

  it("handles mocked Google Drive listing and Etsy draft creation", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            files: [{ id: "file1", name: "poster.png", mimeType: "image/png", size: "12345" }],
            nextPageToken: "next-tok",
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ listing_id: 987654321, state: "draft" }), { status: 200 })
      );

    const drivePage = await listDriveFolderChildrenPage({
      accessToken: "mock-google-token",
      folderId: "root",
    });
    expect(drivePage.files).toHaveLength(1);
    expect(drivePage.nextPageToken).toBe("next-tok");

    process.env.ETSY_API_KEYSTRING = "mock-keystring";
    const draft = await createDraftDigitalListing({
      accessToken: "mock-etsy-token",
      shopId: 12345,
      payload: {
        title: "Minimalist Botanical Print",
        description: "High resolution 300 DPI printable wall art digital download.",
        price: 4.99,
        quantity: 999,
        who_made: "i_did",
        when_made: "2020_2026",
        taxonomy_id: 2078,
        type: "download",
        tags: ["wall art", "botanical print"],
        should_auto_renew: true,
        is_supply: false,
      },
    });
    expect(draft.listing_id).toBe(987654321);
    fetchSpy.mockRestore();
  });
});
