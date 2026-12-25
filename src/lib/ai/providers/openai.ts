import { ProviderError, type ProviderAdapter, type StructuredRequest } from "../types";
import { httpError, jsonSchema, parseJson, schemaInstruction } from "../json";

type Mode = "json_schema" | "json_object" | "prompt";

/**
 * OpenAI Chat Completions and every OpenAI-compatible API (OpenRouter, Groq, Mistral, DeepSeek, xAI,
 * Together, Ollama, LM Studio, vLLM...). Model support for structured output varies, so each call steps
 * down: strict JSON schema, then JSON mode, then plain text with the schema in the prompt.
 */
function make(id: string, defaultBase: string, defaultModel: string | null): ProviderAdapter {
  return {
    id,
    supportsVision: true,
    async structured<T>(req: StructuredRequest<T>, cfg: { apiKey: string; model?: string | null; baseUrl?: string | null }) {
      const model = cfg.model || defaultModel;
      if (!model) throw new ProviderError("Pick a model for this provider.", "other");
      const base = (cfg.baseUrl || defaultBase).replace(/\/+$/, "");
      const official = /(^|\.)openai\.com$/.test(new URL(base).hostname);
      const user = req.content.map((p) => p.type === "text" ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.mediaType};base64,${p.data}` } });
      const textOnly = req.content.every((p) => p.type === "text");
      let last: ProviderError | null = null;
      // These think at medium effort unless told otherwise, and the member pays for it. A short offer doesn't need it.
      let effort = /(^|\.)(openai\.com|openrouter\.ai|groq\.com)$/.test(new URL(base).hostname) && /^(openai\/)?(gpt-(oss|[5-9])|o\d)/.test(model);

      const modes: Mode[] = ["json_schema", "json_object", "prompt"];
      for (let i = 0; i < modes.length; i++) {
        const mode = modes[i];
        const system = mode === "json_schema" ? req.system : req.system + schemaInstruction(req.schema);
        const body: Record<string, unknown> = {
          model,
          messages: [{ role: "system", content: system }, { role: "user", content: textOnly ? req.content.map((p) => (p as { text: string }).text).join("\n\n") : user }],
          // Official OpenAI reasoning models only accept max_completion_tokens; most compatible servers take max_tokens.
          ...(official ? { max_completion_tokens: Math.max(req.maxTokens ?? 4000, 4000) } : { max_tokens: req.maxTokens ?? 4000 }),
        };
        if (mode === "json_schema") body.response_format = { type: "json_schema", json_schema: { name: "result", schema: jsonSchema(req.schema), strict: false } };
        if (mode === "json_object") body.response_format = { type: "json_object" };

        if (effort) body.reasoning_effort = "low";

        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}), "X-Title": "Amidly" },
          body: JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(90_000),
        }).catch((e) => { throw new ProviderError(`Couldn't reach ${base}: ${(e as Error).message}`, "unavailable"); });

        if (!res.ok) {
          const text = await res.text().catch(() => ""), err = httpError(res.status, text);
          if (effort && res.status === 400 && /reasoning/i.test(text)) { effort = false; i--; continue; } // same format, without the hint
          // 400/422 usually means "this model doesn't support that response format": step down.
          if (res.status === 400 || res.status === 422) { last = err; continue; }
          throw err;
        }
        const json = await res.json();
        const choice = json.choices?.[0];
        if (choice?.finish_reason === "content_filter") throw new ProviderError("model declined", "refused");
        const msg = choice?.message;
        if (msg?.refusal) throw new ProviderError("model declined", "refused");
        const text = typeof msg?.content === "string" ? msg.content : Array.isArray(msg?.content) ? msg.content.map((c: { text?: string }) => c.text ?? "").join("") : "";
        try {
          return { data: parseJson(text, req.schema), model: json.model ?? model, inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 };
        } catch (e) { last = e as ProviderError; continue; }
      }
      throw last ?? new ProviderError("no usable output", "invalid_output");
    },
  };
}

export const openaiAdapter = make("openai", "https://api.openai.com/v1", "gpt-6-luna");
export const openaiCompatibleAdapter = make("openai_compatible", "http://localhost:11434/v1", null);
