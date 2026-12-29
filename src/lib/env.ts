import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional().or(z.literal("")),
  SUPABASE_SECRET_KEY: z.string().optional().or(z.literal("")),

  GOOGLE_CLIENT_ID: z.string().optional().or(z.literal("")),
  GOOGLE_CLIENT_SECRET: z.string().optional().or(z.literal("")),
  GOOGLE_REDIRECT_URI: z.string().optional().or(z.literal("")),

  ETSY_API_KEYSTRING: z.string().optional().or(z.literal("")),
  ETSY_SHARED_SECRET: z.string().optional().or(z.literal("")),
  ETSY_REDIRECT_URI: z.string().optional().or(z.literal("")),

  AI_PROVIDER: z.enum(["openai", "anthropic", "gemini", "groq", "custom"]).default("openai"),
  AI_API_KEY: z.string().optional().or(z.literal("")),
  AI_MODEL: z.string().default("gpt-4o-mini"),
  AI_BASE_URL: z.string().optional().or(z.literal("")),

  AI_FALLBACK_PROVIDER: z
    .enum(["openai", "anthropic", "gemini", "groq", "custom"])
    .optional()
    .or(z.literal("")),
  AI_FALLBACK_API_KEY: z.string().optional().or(z.literal("")),
  AI_FALLBACK_MODEL: z.string().optional().or(z.literal("")),

  IMAGE_PROVIDER: z.enum(["openai", "stability", "local-sharp"]).default("local-sharp"),
  IMAGE_API_KEY: z.string().optional().or(z.literal("")),

  TOKEN_ENCRYPTION_KEY: z.string().optional().or(z.literal("")),
  CRON_SECRET: z.string().optional().or(z.literal("")),
  ETSY_SANDBOX_MODE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
    cachedEnv = serverEnvSchema.parse({});
    return cachedEnv;
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export interface ConfigStatus {
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  googleConfigured: boolean;
  etsyConfigured: boolean;
  aiConfigured: boolean;
  encryptionConfigured: boolean;
  cronConfigured: boolean;
  sandboxMode: boolean;
  aiProvider: string;
  aiModel: string;
  imageProvider: string;
  missingRequired: string[];
}

export function getConfigStatus(): ConfigStatus {
  const env = getServerEnv();
  const supabaseConfigured = Boolean(
    env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
  const supabaseAdminConfigured = Boolean(supabaseConfigured && env.SUPABASE_SECRET_KEY);
  const googleConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const etsyConfigured = Boolean(env.ETSY_API_KEYSTRING && env.ETSY_SHARED_SECRET);
  const aiConfigured = Boolean(env.AI_API_KEY);
  const encryptionConfigured = Boolean(env.TOKEN_ENCRYPTION_KEY && env.TOKEN_ENCRYPTION_KEY.length >= 32);
  const cronConfigured = Boolean(env.CRON_SECRET);

  const missingRequired: string[] = [];
  if (!supabaseConfigured) {
    missingRequired.push("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }
  if (!env.SUPABASE_SECRET_KEY) missingRequired.push("SUPABASE_SECRET_KEY");
  if (!encryptionConfigured) missingRequired.push("TOKEN_ENCRYPTION_KEY");

  return {
    supabaseConfigured,
    supabaseAdminConfigured,
    googleConfigured,
    etsyConfigured,
    aiConfigured,
    encryptionConfigured,
    cronConfigured,
    sandboxMode: env.ETSY_SANDBOX_MODE,
    aiProvider: env.AI_PROVIDER,
    aiModel: env.AI_MODEL,
    imageProvider: env.IMAGE_PROVIDER,
    missingRequired,
  };
}
