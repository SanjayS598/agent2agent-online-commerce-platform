import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/lib/env";
import { ProviderError, type ProviderAdapter, type StructuredRequest } from "../types";
import { jsonSchema, parseJson, schemaInstruction } from "../json";

const clients = new Map<string, Anthropic>();
function client(apiKey: string) {
  let c = clients.get(apiKey);
  if (!c) { c = new Anthropic({ apiKey }); clients.set(apiKey, c); }
  return c;
}

export const anthropicAdapter: ProviderAdapter = {
  id: "anthropic",
  supportsVision: true,
  async structured<T>(req: StructuredRequest<T>, cfg: { apiKey: string; model?: string | null }) {
    const model = cfg.model || (req.tier === "complex" ? serverEnv.modelComplex : serverEnv.modelRoutine);
    const content: Anthropic.ContentBlockParam[] = req.content.map((p) =>
      p.type === "text"
        ? { type: "text", text: p.text }
        : { type: "image", source: { type: "base64", media_type: p.mediaType as "image/jpeg", data: p.data } },
    );
    const schema = jsonSchema(req.schema);
    try {
      // Cost-first: low effort everywhere. On Haiku 5.5, routine steps also skip thinking (allowed at
      // effort high or below); complex steps (photos, big negotiations) keep a little adaptive thinking.
      const haiku = model.startsWith("claude-haiku-5");
      let res: Anthropic.Message;
      try {
        res = await client(cfg.apiKey).messages.create({
          model,
          max_tokens: req.maxTokens ?? 2000,
          ...(haiku && req.tier === "routine" ? { thinking: { type: "disabled" as const } } : {}),
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content }],
          output_config: { effort: "low", format: { type: "json_schema", schema } },
        });
      } catch (e) {
        // Older Claude models don't take effort or structured output: ask for JSON in the prompt instead.
        if (!(e instanceof Anthropic.BadRequestError)) throw e;
        res = await client(cfg.apiKey).messages.create({
          model,
          max_tokens: req.maxTokens ?? 2000,
          system: req.system + schemaInstruction(req.schema),
          messages: [{ role: "user", content }],
        });
      }
      if (res.stop_reason === "refusal") throw new ProviderError("model declined", "refused");
      if (res.stop_reason !== "end_turn" && res.stop_reason !== "stop_sequence") throw new ProviderError(`no usable output: ${res.stop_reason}`, "invalid_output");
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
      return { data: parseJson(text, req.schema), model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ProviderError(e.message, "auth");
      if (e instanceof Anthropic.RateLimitError) throw new ProviderError(e.message, "rate_limit");
      if (e instanceof Anthropic.NotFoundError) throw new ProviderError(`Model not found: ${model}`, "no_model");
      if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) throw new ProviderError("This account has no credit left.", "credit");
      if (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError) throw new ProviderError((e as Error).message, "unavailable");
      if (e instanceof SyntaxError) throw new ProviderError("malformed JSON", "invalid_output");
      throw new ProviderError((e as Error).message, "other");
    }
  },
};
