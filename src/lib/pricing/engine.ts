export interface PriceEstimateBreakdown {
  priceCents: number;
  currency: string;
  estimatedListingFeeCents: number;
  estimatedTransactionFeeCents: number;
  estimatedProcessingFeeCents: number;
  estimatedTotalFeesCents: number;
  estimatedNetCents: number;
  disclaimer: string;
}

export function validatePriceCents(params: {
  priceCents: number;
  minPriceCents?: number;
  maxPriceCents?: number;
}): { valid: boolean; clampedCents: number; reason?: string } {
  const min = Math.max(20, params.minPriceCents ?? 199); // Etsy minimum ~$0.20
  const max = params.maxPriceCents ?? 99000;

  if (!Number.isFinite(params.priceCents) || params.priceCents <= 0) {
    return { valid: false, clampedCents: min, reason: "Price must be a positive amount." };
  }
  if (params.priceCents < min) {
    return {
      valid: false,
      clampedCents: min,
      reason: `Price ${(params.priceCents / 100).toFixed(2)} is below configured minimum ${(min / 100).toFixed(2)}.`,
    };
  }
  if (params.priceCents > max) {
    return {
      valid: false,
      clampedCents: max,
      reason: `Price ${(params.priceCents / 100).toFixed(2)} exceeds configured maximum ${(max / 100).toFixed(2)}.`,
    };
  }
  return { valid: true, clampedCents: Math.round(params.priceCents) };
}

/**
 * Computes estimated Etsy fees separately from actual earnings.
 * Standard US Etsy rates used as an estimate (6.5% transaction + ~3% + $0.25 processing + $0.20 listing).
 */
export function estimateEtsyFees(priceCents: number, currency = "USD"): PriceEstimateBreakdown {
  const safePrice = Math.max(0, Math.round(priceCents));
  const estimatedListingFeeCents = 20;
  const estimatedTransactionFeeCents = Math.round(safePrice * 0.065);
  const estimatedProcessingFeeCents = Math.round(safePrice * 0.03) + 25;
  const estimatedTotalFeesCents =
    estimatedListingFeeCents + estimatedTransactionFeeCents + estimatedProcessingFeeCents;
  const estimatedNetCents = Math.max(0, safePrice - estimatedTotalFeesCents);

  return {
    priceCents: safePrice,
    currency,
    estimatedListingFeeCents,
    estimatedTransactionFeeCents,
    estimatedProcessingFeeCents,
    estimatedTotalFeesCents,
    estimatedNetCents,
    disclaimer:
      "Fee estimates are approximate and vary by seller region, offsite ads, and taxes. Suggested prices do not guarantee sales.",
  };
}
