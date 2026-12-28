import { z } from "zod";
import { ETSY_MAX_TAG_LENGTH, ETSY_MAX_TAGS, ETSY_MAX_TITLE_LENGTH } from "@/lib/seo/etsy-seo";

export const etsyDraftListingSchema = z.object({
  title: z.string().min(5).max(ETSY_MAX_TITLE_LENGTH),
  description: z.string().min(20),
  price: z.number().positive().max(50000),
  quantity: z.number().int().min(1).max(999).default(999),
  who_made: z.enum(["i_did", "someone_else", "collective"]).default("i_did"),
  when_made: z
    .enum(["made_to_order", "2020_2026", "2010_2019", "2007_2009", "before_2007"])
    .default("2020_2026"),
  taxonomy_id: z.number().int().positive(),
  type: z.literal("download"),
  tags: z.array(z.string().min(1).max(ETSY_MAX_TAG_LENGTH)).max(ETSY_MAX_TAGS),
  should_auto_renew: z.boolean().default(false),
  is_supply: z.boolean().default(false),
});

export type EtsyDraftListingPayload = z.infer<typeof etsyDraftListingSchema>;

export function validateEtsyDraftPayload(payload: unknown): {
  valid: boolean;
  data?: EtsyDraftListingPayload;
  errors: string[];
} {
  const res = etsyDraftListingSchema.safeParse(payload);
  if (res.success) {
    return { valid: true, data: res.data, errors: [] };
  }
  return {
    valid: false,
    errors: res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
  };
}
