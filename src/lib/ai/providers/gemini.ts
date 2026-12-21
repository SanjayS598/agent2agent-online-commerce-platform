import { z } from "zod";
import { ProviderError, type ProviderAdapter, type StructuredRequest } from "../types";

export const geminiAdapter: ProviderAdapter = {
  id: "gemini",
  supportsVision: true,
  async structured<T>(req: StructuredRequest<T>, cfg: { apiKey: string; model?: string | null }) {
    const model = cfg.model || (req.tier === "complex" ? "gemini-2.5-pro" : "gemini-2.5-flash");
    const schema = z.toJSONSchema(req.schema, { target: "openapi-3.0" }) as Record<string, unknown>;
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: req.content.map((p) => p.type === "text" ? { text: p.text } : { inlineData: { mimeType: p.mediaType, data: p.data } }) }],
        generationConfig: { responseMimeType: "application/json", responseSchema: schema, maxOutputTokens: req.maxTokens ?? 4000 },
      }),
      signal: AbortSignal.timeout(60_000),
    }).catch((e) => { throw new ProviderError(String(e), "unavailable"); });
    if (res.status === 401 || res.status === 403) throw new ProviderError("authentication failed", "auth");
    if (res.status === 429) throw new ProviderError("rate limited", "rate_limit");
    if (!res.ok) throw new ProviderError(`HTTP ${res.status}`, res.status >= 500 ? "unavailable" : "other");
    const json = await res.json();
    const text = json.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    let parsed;
    try { parsed = req.schema.safeParse(JSON.parse(text)); } catch { throw new ProviderError("malformed JSON", "invalid_output"); }
    if (!parsed.success) throw new ProviderError("schema validation failed", "invalid_output");
    return { data: parsed.data, model, inputTokens: json.usageMetadata?.promptTokenCount ?? 0, outputTokens: json.usageMetadata?.candidatesTokenCount ?? 0 };
  },
};
