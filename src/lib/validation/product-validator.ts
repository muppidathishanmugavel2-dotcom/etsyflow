import { validateEtsySeo } from "@/lib/seo/etsy-seo";
import { validatePriceCents } from "@/lib/pricing/engine";

export interface ProductValidationInput {
  title: string;
  description: string;
  etsyTags: string[];
  priceCents: number;
  minPriceCents?: number;
  maxPriceCents?: number;
  aiConfidence: number | null;
  minAiConfidence?: number;
  ownershipVerified: boolean;
  sellerRightsConfirmed: boolean;
  sourceFiles: Array<{
    fileKind: string;
    processingStatus: string;
    ownershipStatus: string;
    isDuplicate: boolean;
  }>;
  packagedFilesCount: number;
  previewImagesCount: number;
}

export interface ValidationReport {
  status: "valid" | "quarantined" | "failed";
  issues: string[];
  quarantineReasons: string[];
}

export function validateProductForPublishing(input: ProductValidationInput): ValidationReport {
  const issues: string[] = [];
  const quarantineReasons: string[] = [];

  if (!input.sellerRightsConfirmed) {
    quarantineReasons.push("Seller rights & Etsy Creativity Standards declaration not confirmed.");
  }

  if (!input.ownershipVerified) {
    quarantineReasons.push("Product ownership has not been verified.");
  }

  if (input.sourceFiles.length === 0) {
    issues.push("Product has no associated source files.");
  }

  for (const f of input.sourceFiles) {
    if (f.fileKind === "unsupported" || f.processingStatus === "quarantined") {
      quarantineReasons.push("Contains unsupported or quarantined source file.");
    }
    if (f.ownershipStatus === "uncertain" || f.ownershipStatus === "restricted") {
      quarantineReasons.push(`Source file has ${f.ownershipStatus} ownership status.`);
    }
    if (f.isDuplicate) {
      quarantineReasons.push("Source file is flagged as a duplicate.");
    }
  }

  const minConf = input.minAiConfidence ?? 0.75;
  if (input.aiConfidence !== null && input.aiConfidence < minConf) {
    quarantineReasons.push(
      `AI confidence (${input.aiConfidence.toFixed(2)}) is below threshold (${minConf.toFixed(2)}).`
    );
  }

  const seo = validateEtsySeo({
    title: input.title,
    description: input.description,
    tags: input.etsyTags,
  });
  if (!seo.valid) {
    issues.push(...seo.issues);
  }

  const priceCheck = validatePriceCents({
    priceCents: input.priceCents,
    minPriceCents: input.minPriceCents,
    maxPriceCents: input.maxPriceCents,
  });
  if (!priceCheck.valid && priceCheck.reason) {
    issues.push(priceCheck.reason);
  }

  if (input.packagedFilesCount === 0) {
    issues.push("No prepared digital download package found.");
  }
  if (input.previewImagesCount === 0) {
    issues.push("No preview listing images generated.");
  }

  if (quarantineReasons.length > 0) {
    return {
      status: "quarantined",
      issues: [...quarantineReasons, ...issues],
      quarantineReasons,
    };
  }

  if (issues.length > 0) {
    return {
      status: "failed",
      issues,
      quarantineReasons: [],
    };
  }

  return {
    status: "valid",
    issues: [],
    quarantineReasons: [],
  };
}
