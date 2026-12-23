export const ETSY_MAX_TITLE_LENGTH = 140;
export const ETSY_MAX_TAGS = 13;
export const ETSY_MAX_TAG_LENGTH = 20;

export interface SeoValidationResult {
  valid: boolean;
  issues: string[];
  sanitizedTitle: string;
  normalizedTags: string[];
}

export function sanitizeEtsyTitle(title: string): string {
  return title
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, ETSY_MAX_TITLE_LENGTH);
}

export function normalizeEtsyTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of tags) {
    const cleaned = raw
      .replace(/,/g, " ")
      .replace(/[^\p{L}\p{N}\s\-']/gu, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, ETSY_MAX_TAG_LENGTH);

    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= ETSY_MAX_TAGS) break;
  }

  return result;
}

export function validateEtsySeo(params: {
  title: string;
  description: string;
  tags: string[];
}): SeoValidationResult {
  const issues: string[] = [];
  const sanitizedTitle = sanitizeEtsyTitle(params.title);
  const normalizedTags = normalizeEtsyTags(params.tags);

  if (params.title.trim().length < 5) {
    issues.push("Title must be at least 5 characters long.");
  }
  if (params.title.length > ETSY_MAX_TITLE_LENGTH) {
    issues.push(`Title exceeds Etsy's ${ETSY_MAX_TITLE_LENGTH}-character limit.`);
  }
  if (params.description.trim().length < 20) {
    issues.push("Description is too short (minimum 20 characters).");
  }
  if (params.tags.length > ETSY_MAX_TAGS) {
    issues.push(`Etsy allows at most ${ETSY_MAX_TAGS} tags.`);
  }
  for (const tag of params.tags) {
    if (tag.trim().length > ETSY_MAX_TAG_LENGTH) {
      issues.push(`Tag "${tag}" exceeds Etsy's ${ETSY_MAX_TAG_LENGTH}-character limit.`);
    }
    if (tag.includes(",")) {
      issues.push(`Tag "${tag}" contains a comma, which Etsy rejects.`);
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    sanitizedTitle,
    normalizedTags,
  };
}
