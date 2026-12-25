import { ProviderError, type ProviderAdapter, type StructuredRequest } from "../types";
import { httpError, jsonSchema, parseJson, schemaInstruction } from "../json";

/** Google Gemini API. Tries native JSON Schema output, then JSON mode with the schema in the prompt. */
export const geminiAdapter: ProviderAdapter = {
  id: "gemini",
  supportsVision: true,
  async structured<T>(req: StructuredRequest<T>, cfg: { apiKey: string; model?: string | null }) {
    const model = (cfg.model || "gemini-3.5-flash-lite").replace(/^models\//, "");
    const parts = req.content.map((p) => p.type === "text" ? { text: p.text } : { inlineData: { mimeType: p.mediaType, data: p.data } });
    let last: ProviderError | null = null;
    for (const native of [true, false]) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: native ? req.system : req.system + schemaInstruction(req.schema) }] },
          contents: [{ role: "user", parts }],
          generationConfig: { responseMimeType: "application/json", ...(native ? { responseJsonSchema: jsonSchema(req.schema) } : {}), maxOutputTokens: Math.max(req.maxTokens ?? 4000, 4000) },
        }),
        signal: AbortSignal.timeout(90_000),
      }).catch((e) => { throw new ProviderError(`Couldn't reach Gemini: ${(e as Error).message}`, "unavailable"); });
      if (!res.ok) {
        const err = httpError(res.status === 400 && /API key/i.test(await res.clone().text()) ? 401 : res.status, await res.text().catch(() => ""));
        if (res.status === 400 && err.kind !== "auth") { last = err; continue; }
        throw err;
      }
      const json = await res.json();
      const cand = json.candidates?.[0];
      if (json.promptFeedback?.blockReason || cand?.finishReason === "SAFETY") throw new ProviderError("model declined", "refused");
      const text = cand?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      try {
        return { data: parseJson(text, req.schema), model, inputTokens: json.usageMetadata?.promptTokenCount ?? 0, outputTokens: json.usageMetadata?.candidatesTokenCount ?? 0 };
      } catch (e) { last = e as ProviderError; }
    }
    throw last ?? new ProviderError("no usable output", "invalid_output");
  },
};
