import { z } from "zod";
import { runAICompletion } from "@/lib/ai/provider";
import { normalizeEtsyTags, sanitizeEtsyTitle } from "@/lib/seo/etsy-seo";

export const generatedProductSchema = z.object({
  title: z.string().min(3).max(140),
  category: z.string().min(2),
  description: z.string().min(20),
  features: z.array(z.string()).min(1).max(10),
  whatsIncluded: z.array(z.string()).min(1).max(20),
  buyerInstructions: z.string().min(10),
  targetAudience: z.string().min(3),
  seoTitle: z.string().min(3).max(140),
  seoKeywords: z.array(z.string()).min(1).max(20),
  etsyTags: z.array(z.string()).min(1).max(13),
  suggestedPriceCents: z.number().int().min(100).max(50000),
  bundleRecommendation: z.string().optional(),
  imageConcepts: z.array(z.string()).min(1).max(6),
  confidence: z.number().min(0).max(1),
});

export type GeneratedProduct = z.infer<typeof generatedProductSchema>;

export interface SourceFileSummary {
  id: string;
  originalName: string;
  originalFolder: string;
  mimeType: string;
  extension: string | null;
  fileSize: number;
  fileKind: string;
}

export async function generateProductFromFiles(params: {
  userId: string;
  files: SourceFileSummary[];
  currency?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<GeneratedProduct> {
  const fileListText = params.files
    .map(
      (f) =>
        `- ${f.originalName} (folder: ${f.originalFolder}, kind: ${f.fileKind}, ext: ${
          f.extension ?? "unknown"
        }, size: ${f.fileSize} bytes)`
    )
    .join("\n");

  const systemPrompt = `You are an Etsy digital-product merchandiser.
Analyze ONLY the provided digital files and their metadata.
STRICT RULES:
1. NEVER invent features, formats, page counts, or software compatibility not evidenced by the file names, extensions, or folder paths.
2. Etsy titles must be <= 140 characters.
3. Etsy tags must have at most 13 tags, each <= 20 characters, no commas.
4. Do not invent search volume statistics or guarantee sales.
5. Output valid JSON matching:
{
  "title": string,
  "category": string,
  "description": string,
  "features": string[],
  "whatsIncluded": string[],
  "buyerInstructions": string,
  "targetAudience": string,
  "seoTitle": string,
  "seoKeywords": string[],
  "etsyTags": string[],
  "suggestedPriceCents": number,
  "bundleRecommendation": string,
  "imageConcepts": string[],
  "confidence": number (0 to 1)
}`;

  const userPrompt = `Generate an Etsy digital product listing in ${params.currency ?? "USD"} for these actual files:\n${fileListText}`;

  const res = await runAICompletion<Record<string, unknown>>({
    userId: params.userId,
    generationType: "product",
    systemPrompt,
    userPrompt,
    model: params.model,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
  });

  const parsed = generatedProductSchema.parse(res.data);

  return {
    ...parsed,
    title: sanitizeEtsyTitle(parsed.title),
    seoTitle: sanitizeEtsyTitle(parsed.seoTitle),
    etsyTags: normalizeEtsyTags(parsed.etsyTags),
  };
}
