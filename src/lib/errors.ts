export type ErrorCode =
  | "GOOGLE_AUTH_EXPIRED"
  | "GOOGLE_RATE_LIMIT"
  | "ETSY_AUTH_ERROR"
  | "ETSY_RATE_LIMIT"
  | "ETSY_VALIDATION_ERROR"
  | "SUPABASE_ERROR"
  | "AI_PROVIDER_ERROR"
  | "UNSUPPORTED_FILE"
  | "UPLOAD_INTERRUPTED"
  | "INVALID_ZIP"
  | "DUPLICATE_PRODUCT"
  | "STORAGE_QUOTA"
  | "PREVIEW_FAILED"
  | "CONFIGURATION_MISSING"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

const RETRYABLE_CODES = new Set<ErrorCode>([
  "GOOGLE_RATE_LIMIT",
  "ETSY_RATE_LIMIT",
  "SUPABASE_ERROR",
  "AI_PROVIDER_ERROR",
  "UPLOAD_INTERRUPTED",
  "PREVIEW_FAILED",
]);

const USER_FRIENDLY_MESSAGES: Record<ErrorCode, string> = {
  GOOGLE_AUTH_EXPIRED: "Your Google Drive connection has expired. Please reconnect Google Drive in Integrations.",
  GOOGLE_RATE_LIMIT: "Google Drive API rate limit reached. The job will automatically retry with backoff.",
  ETSY_AUTH_ERROR: "Etsy authentication failed or expired. Please reconnect your Etsy shop.",
  ETSY_RATE_LIMIT: "Etsy API rate limit reached. Publishing will resume automatically after cooldown.",
  ETSY_VALIDATION_ERROR: "Etsy rejected the listing payload. Review title, tags, price, or files before retrying.",
  SUPABASE_ERROR: "Database or storage operation failed temporarily. Please retry.",
  AI_PROVIDER_ERROR: "The AI provider returned an error or timed out. Check your API key and quota.",
  UNSUPPORTED_FILE: "This file format is not supported for automated digital product creation.",
  UPLOAD_INTERRUPTED: "File transfer was interrupted and can be resumed safely.",
  INVALID_ZIP: "The ZIP archive failed security or integrity checks (e.g., path traversal or corruption).",
  DUPLICATE_PRODUCT: "A matching product or file already exists in your catalog.",
  STORAGE_QUOTA: "Storage quota exceeded. Free up space or upgrade your storage plan.",
  PREVIEW_FAILED: "Preview image generation failed for this product.",
  CONFIGURATION_MISSING: "Required environment variables or integration credentials are missing.",
  UNAUTHORIZED: "Authentication required to perform this action.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
  INTERNAL_ERROR: "An unexpected error occurred. Check Activity Logs for details.",
};

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly retryable: boolean;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message?: string,
    options?: {
      statusCode?: number;
      retryable?: boolean;
      details?: Record<string, unknown>;
      cause?: unknown;
    }
  ) {
    super(message ?? USER_FRIENDLY_MESSAGES[code], { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.statusCode = options?.statusCode ?? (code === "UNAUTHORIZED" ? 401 : 400);
    this.retryable = options?.retryable ?? RETRYABLE_CODES.has(code);
    this.details = options?.details;
  }

  public get userMessage(): string {
    return USER_FRIENDLY_MESSAGES[this.code] || this.message;
  }
}

export function isRetryableError(err: unknown): boolean {
  if (err instanceof AppError) return err.retryable;
  return false;
}

export function redactSecrets(input: string): string {
  return input
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, "$1[REDACTED]")
    .replace(/(sk-[A-Za-z0-9]{10,})/g, "[REDACTED_KEY]")
    .replace(/(refresh_token|access_token|client_secret|shared_secret)=([^&\s]+)/gi, "$1=[REDACTED]");
}

export function toErrorResponse(err: unknown): {
  status: number;
  body: { error: string; code: ErrorCode; retryable: boolean };
} {
  if (err instanceof AppError) {
    return {
      status: err.statusCode,
      body: {
        error: redactSecrets(err.userMessage),
        code: err.code,
        retryable: err.retryable,
      },
    };
  }
  const msg = err instanceof Error ? redactSecrets(err.message) : "Unexpected error";
  return {
    status: 500,
    body: {
      error: msg,
      code: "INTERNAL_ERROR",
      retryable: false,
    },
  };
}
