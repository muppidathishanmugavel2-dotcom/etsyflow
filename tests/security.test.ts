import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, generatePkcePair } from "@/lib/security/crypto";
import { redactSecrets } from "@/lib/errors";
import { validateProductForPublishing } from "@/lib/validation/product-validator";

describe("Security, Token Encryption, and Compliance Quarantine", () => {
  it("encrypts and decrypts OAuth tokens using AES-256-GCM", () => {
    process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const original = "ya29.mock-refresh-token-value";
    const encrypted = encryptSecret(original);
    expect(encrypted).not.toContain(original);
    expect(decryptSecret(encrypted)).toBe(original);
  });

  it("generates valid PKCE verifier and S256 challenge", () => {
    const pkce = generatePkcePair();
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.codeChallenge.length).toBeGreaterThanOrEqual(43);
    expect(pkce.codeVerifier).not.toBe(pkce.codeChallenge);
  });

  it("redacts Bearer tokens and API keys from error logs", () => {
    const redacted = redactSecrets("Authorization: Bearer super_secret_token_123 sk-abcdefghijklmnop");
    expect(redacted).not.toContain("super_secret_token_123");
    expect(redacted).not.toContain("sk-abcdefghijklmnop");
  });

  it("quarantines products with unverified ownership or low AI confidence", () => {
    const report = validateProductForPublishing({
      title: "Printable Planner",
      description: "A complete 30-page printable daily planner PDF.",
      etsyTags: ["printable planner", "daily planner"],
      priceCents: 499,
      aiConfidence: 0.45,
      minAiConfidence: 0.75,
      ownershipVerified: false,
      sellerRightsConfirmed: false,
      sourceFiles: [
        {
          fileKind: "document",
          processingStatus: "downloaded",
          ownershipStatus: "uncertain",
          isDuplicate: false,
        },
      ],
      packagedFilesCount: 1,
      previewImagesCount: 2,
    });

    expect(report.status).toBe("quarantined");
    expect(report.quarantineReasons.length).toBeGreaterThanOrEqual(3);
  });
});
