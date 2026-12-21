import { z } from "zod";
import { ProviderError, type ProviderAdapter, type StructuredRequest } from "../types";

/** OpenAI Chat Completions and any OpenAI-compatible endpoint (local models, gateways). */
function make(id: string, defaultBase: string, defaults: { complex: string; routine: string }): ProviderAdapter {
  return {
    id,
    supportsVision: true,
    async structured<T>(req: StructuredRequest<T>, cfg: { apiKey: string; model?: string | null; baseUrl?: string | null }) {
      const model = cfg.model || (req.tier === "complex" ? defaults.complex : defaults.routine);
      const base = (cfg.baseUrl || defaultBase).replace(/\/$/, "");
      const schema = z.toJSONSchema(req.schema, { target: "draft-7" }) as Record<string, unknown>;
      delete schema.$schema;
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.content.map((p) => p.type === "text" ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.mediaType};base64,${p.data}` } }) },
          ],
          response_format: { type: "json_schema", json_schema: { name: "result", schema, strict: false } },
          max_tokens: req.maxTokens ?? 4000,
        }),
        signal: AbortSignal.timeout(60_000),
      }).catch((e) => { throw new ProviderError(String(e), "unavailable"); });
      if (res.status === 401 || res.status === 403) throw new ProviderError("authentication failed", "auth");
      if (res.status === 429) throw new ProviderError("rate limited", "rate_limit");
      if (!res.ok) throw new ProviderError(`HTTP ${res.status}`, res.status >= 500 ? "unavailable" : "other");
      const json = await res.json();
      const text = json.choices?.[0]?.message?.content ?? "";
      let parsed;
      try { parsed = req.schema.safeParse(JSON.parse(text)); } catch { throw new ProviderError("malformed JSON", "invalid_output"); }
      if (!parsed.success) throw new ProviderError("schema validation failed", "invalid_output");
      return { data: parsed.data, model, inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 };
    },
  };
}
export const openaiAdapter = make("openai", "https://api.openai.com/v1", { complex: "gpt-5", routine: "gpt-5-mini" });
export const openaiCompatibleAdapter = make("openai_compatible", "http://localhost:11434/v1", { complex: "llama3.1", routine: "llama3.1" });
