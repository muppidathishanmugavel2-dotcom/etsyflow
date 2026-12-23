import { describe, expect, it } from "vitest";
import { generateBundleProposals } from "@/lib/bundles/generator";
import { normalizeEtsyTags, sanitizeEtsyTitle, validateEtsySeo } from "@/lib/seo/etsy-seo";
import { estimateEtsyFees, validatePriceCents } from "@/lib/pricing/engine";

describe("Bundle, SEO, and Pricing Engines", () => {
  it("groups related non-duplicate files by folder and kind", () => {
    const proposals = generateBundleProposals([
      {
        id: "1",
        originalName: "art-1.png",
        originalFolder: "/Boho Wall Art",
        fileKind: "image",
        extension: "png",
        fileSize: 50000,
        suggestedCategoryName: "Printable Wall Art & Design",
        isDuplicate: false,
        suitabilityScore: 0.9,
      },
      {
        id: "2",
        originalName: "art-2.png",
        originalFolder: "/Boho Wall Art",
        fileKind: "image",
        extension: "png",
        fileSize: 50000,
        suggestedCategoryName: "Printable Wall Art & Design",
        isDuplicate: false,
        suitabilityScore: 0.9,
      },
      {
        id: "3",
        originalName: "art-3.png",
        originalFolder: "/Boho Wall Art",
        fileKind: "image",
        extension: "png",
        fileSize: 50000,
        suggestedCategoryName: "Printable Wall Art & Design",
        isDuplicate: false,
        suitabilityScore: 0.9,
      },
      {
        id: "4",
        originalName: "dup.png",
        originalFolder: "/Boho Wall Art",
        fileKind: "image",
        extension: "png",
        fileSize: 50000,
        suggestedCategoryName: "Printable Wall Art & Design",
        isDuplicate: true,
        suitabilityScore: 0.9,
      },
    ]);

    expect(proposals).toHaveLength(1);
    expect(proposals[0].files).toHaveLength(3);
    expect(proposals[0].title).toContain("Boho Wall Art");
  });

  it("enforces Etsy SEO title and tag limits", () => {
    const longTitle = "A".repeat(180);
    expect(sanitizeEtsyTitle(longTitle).length).toBe(140);

    const tags = normalizeEtsyTags([
      "wall art",
      "wall art",
      "very-long-tag-that-exceeds-twenty-chars",
      "a,b",
      "printable",
    ]);
    expect(tags.length).toBeLessThanOrEqual(13);
    expect(tags.every((t) => t.length <= 20 && !t.includes(","))).toBe(true);

    const badSeo = validateEtsySeo({
      title: "Hi",
      description: "Too short",
      tags: Array.from({ length: 15 }, (_, i) => `tag${i}`),
    });
    expect(badSeo.valid).toBe(false);
    expect(badSeo.issues.length).toBeGreaterThanOrEqual(3);
  });

  it("validates price bounds and separates estimated fees", () => {
    expect(validatePriceCents({ priceCents: 499, minPriceCents: 199, maxPriceCents: 9900 }).valid).toBe(true);
    expect(validatePriceCents({ priceCents: 50, minPriceCents: 199 }).valid).toBe(false);

    const fees = estimateEtsyFees(1000, "USD");
    expect(fees.estimatedTotalFeesCents).toBeGreaterThan(0);
    expect(fees.estimatedNetCents).toBeLessThan(1000);
    expect(fees.disclaimer).toContain("do not guarantee sales");
  });
});
