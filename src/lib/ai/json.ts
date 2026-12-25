import { z } from "zod";
import { ProviderError } from "./types";

/** JSON Schema for a zod schema, without the $schema key some providers reject. */
export function jsonSchema(schema: z.ZodType, target: "draft-7" | "openapi-3.0" = "draft-7") {
  const s = z.toJSONSchema(schema, { target }) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

/** For models without native structured output: describe the shape in the prompt instead. */
export function schemaInstruction(schema: z.ZodType) {
  return `\n\nRespond with one JSON object only, no prose and no code fences. It must match this JSON Schema:\n${JSON.stringify(jsonSchema(schema))}`;
}

/** Parses model text into the schema, tolerating code fences and surrounding prose. */
export function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  const candidates: string[] = [text.trim()];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a >= 0 && b > a) candidates.push(text.slice(a, b + 1));
  for (const c of candidates) {
    let raw: unknown;
    try { raw = JSON.parse(c); } catch { continue; }
    const r = schema.safeParse(raw);
    if (r.success) return r.data;
    throw new ProviderError("schema validation failed", "invalid_output");
  }
  throw new ProviderError("malformed JSON", "invalid_output");
}

/** Maps an HTTP status to the gateway's error kinds. */
export function httpError(status: number, body: string): ProviderError {
  const detail = body.replace(/\s+/g, " ").slice(0, 200);
  if (status === 402 || /insufficient_quota/.test(body)) return new ProviderError("This account has no credit left.", "credit");
  if (status === 403 && /model/i.test(body)) return new ProviderError(`This key can't use that model. ${detail}`, "no_model");
  if (status === 401 || status === 403) return new ProviderError("The provider rejected this key.", "auth");
  if (status === 429) return new ProviderError("rate limited", "rate_limit");
  if (status === 404) return new ProviderError(`Model or endpoint not found. ${detail}`, "no_model");
  return new ProviderError(`HTTP ${status}: ${detail}`, status >= 500 ? "unavailable" : "other");
}
