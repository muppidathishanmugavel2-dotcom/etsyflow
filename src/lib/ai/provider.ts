import { getServerEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { createAdminSupabaseClient } from "@/lib/supabase/server";

export type AIProviderName = "openai" | "anthropic" | "gemini" | "groq" | "custom";

export interface AICompletionRequest {
  userId: string;
  generationType:
    | "categorize"
    | "product"
    | "bundle"
    | "seo"
    | "pricing"
    | "image_concept";
  systemPrompt: string;
  userPrompt: string;
  productId?: string;
  bundleId?: string;
  provider?: AIProviderName;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  apiKey?: string;
  baseUrl?: string;
}

export interface AICompletionResponse<T = Record<string, unknown>> {
  data: T;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

function estimateCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const m = model.toLowerCase();
  let inputPer1M = 0.15;
  let outputPer1M = 0.6;
  if (m.includes("gpt-4o") && !m.includes("mini")) {
    inputPer1M = 2.5;
    outputPer1M = 10.0;
  } else if (m.includes("claude-3-5-sonnet") || m.includes("claude-sonnet")) {
    inputPer1M = 3.0;
    outputPer1M = 15.0;
  } else if (m.includes("gemini-2.5-pro") || m.includes("gemini-1.5-pro")) {
    inputPer1M = 1.25;
    outputPer1M = 5.0;
  }
  return Number(
    ((promptTokens * inputPer1M + completionTokens * outputPer1M) / 1_000_000).toFixed(6)
  );
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  let lastRes: Response | null = null;
  for (let i = 0; i < attempts; i++) {
    const res = await fetch(url, init);
    if (res.status !== 429 && res.status !== 503) {
      return res;
    }
    lastRes = res;
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
    }
  }
  return lastRes!;
}

async function callProviderOnce(params: {
  provider: AIProviderName;
  model: string;
  apiKey: string;
  baseUrl?: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens: number;
}): Promise<{ rawText: string; promptTokens: number; completionTokens: number }> {
  const { provider, model, apiKey, systemPrompt, userPrompt, temperature, maxTokens } = params;
  let rawText = "";
  let promptTokens = 0;
  let completionTokens = 0;

  if (provider === "openai" || provider === "groq" || provider === "custom") {
    const defaultBase =
      provider === "groq" ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1";
    const baseUrl = (params.baseUrl || defaultBase).replace(/\/$/, "");
    const res = await fetchWithRetry(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new AppError(
        "AI_PROVIDER_ERROR",
        `${provider === "groq" ? "Groq" : "OpenAI-compatible"} error (${res.status}): ${errText}`
      );
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    rawText = json.choices?.[0]?.message?.content ?? "{}";
    promptTokens = json.usage?.prompt_tokens ?? 0;
    completionTokens = json.usage?.completion_tokens ?? 0;
  } else if (provider === "anthropic") {
    const res = await fetchWithRetry("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        system: `${systemPrompt}\nRespond strictly with valid JSON.`,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new AppError("AI_PROVIDER_ERROR", `Anthropic error (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    rawText = json.content?.[0]?.text ?? "{}";
    promptTokens = json.usage?.input_tokens ?? 0;
    completionTokens = json.usage?.output_tokens ?? 0;
  } else if (provider === "gemini") {
    const res = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new AppError("AI_PROVIDER_ERROR", `Gemini error (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    promptTokens = json.usageMetadata?.promptTokenCount ?? 0;
    completionTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
  }

  return { rawText, promptTokens, completionTokens };
}

export async function runAICompletion<T = Record<string, unknown>>(
  req: AICompletionRequest
): Promise<AICompletionResponse<T>> {
  const env = getServerEnv();
  let provider: AIProviderName = req.provider ?? env.AI_PROVIDER;
  let model = req.model ?? env.AI_MODEL;
  const apiKey = req.apiKey ?? env.AI_API_KEY;
  const temperature = req.temperature ?? 0.3;
  const maxTokens = req.maxTokens ?? 2000;

  if (!apiKey) {
    throw new AppError(
      "CONFIGURATION_MISSING",
      "AI_API_KEY is not configured. Add it in .env or Settings."
    );
  }

  let result: { rawText: string; promptTokens: number; completionTokens: number };
  try {
    result = await callProviderOnce({
      provider,
      model,
      apiKey,
      baseUrl: req.baseUrl || env.AI_BASE_URL,
      systemPrompt: req.systemPrompt,
      userPrompt: req.userPrompt,
      temperature,
      maxTokens,
    });
  } catch (primaryErr) {
    if (env.AI_FALLBACK_PROVIDER && env.AI_FALLBACK_API_KEY) {
      provider = env.AI_FALLBACK_PROVIDER as AIProviderName;
      model =
        env.AI_FALLBACK_MODEL ||
        (provider === "groq" ? "llama-3.3-70b-versatile" : env.AI_MODEL);
      result = await callProviderOnce({
        provider,
        model,
        apiKey: env.AI_FALLBACK_API_KEY,
        systemPrompt: req.systemPrompt,
        userPrompt: req.userPrompt,
        temperature,
        maxTokens,
      });
    } else {
      throw primaryErr;
    }
  }

  const { rawText, promptTokens, completionTokens } = result;

  let parsed: T;
  try {
    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    parsed = JSON.parse(cleaned) as T;
  } catch {
    throw new AppError("AI_PROVIDER_ERROR", "AI provider returned invalid JSON output.");
  }

  const totalTokens = promptTokens + completionTokens;
  const estimatedCostUsd = estimateCostUsd(model, promptTokens, completionTokens);

  const supabase = createAdminSupabaseClient();
  if (supabase) {
    await supabase.from("ai_generations").insert({
      user_id: req.userId,
      product_id: req.productId ?? null,
      bundle_id: req.bundleId ?? null,
      generation_type: req.generationType,
      provider,
      model,
      prompt: `${req.systemPrompt}\n---\n${req.userPrompt}`,
      response_json: parsed as Record<string, unknown>,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      estimated_cost_usd: estimatedCostUsd,
      processing_status: "completed",
    });
  }

  return {
    data: parsed,
    provider,
    model,
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostUsd,
  };
}
