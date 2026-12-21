import { z } from "zod";
import { route, zText, bad, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { saveAiConnection } from "@/lib/domain/account";
import { testConnection } from "@/lib/ai/gateway";

export const GET = route({}, async ({ userId }) => {
  const { data } = await db().from("ai_provider_connections").select("id, provider, label, model, base_url, credential_hint, status, is_default, fallback_authorized, monthly_token_budget, last_error, created_at").eq("user_id", userId).order("created_at");
  const since = new Date(); since.setDate(1); since.setHours(0, 0, 0, 0);
  const { data: usage } = await db().from("provider_usage").select("connection_id, provider, input_tokens, output_tokens, cost_micros").eq("user_id", userId).gte("created_at", since.toISOString());
  return { connections: data ?? [], usage: usage ?? [] };
});

export const POST = route({
  rate: [10, 60],
  body: z.object({
    provider: z.enum(["anthropic", "openai", "gemini", "openai_compatible"]), label: zText(60).min(1), model: zText(80).nullish(),
    baseUrl: z.string().url().max(300).nullish(), apiKey: z.string().trim().min(8).max(400), makeDefault: z.boolean().default(true),
    fallbackAuthorized: z.boolean().default(false), monthlyTokenBudget: z.number().int().min(1000).max(1_000_000_000).nullish(),
  }),
}, async ({ userId, body, via }) => {
  if (via !== "session") throw forbidden();
  if (body.provider === "openai_compatible") {
    if (!body.baseUrl) throw bad("A base URL is required for OpenAI-compatible endpoints.");
    const u = new URL(body.baseUrl);
    // SSRF guard: no internal network targets in production.
    if (process.env.NODE_ENV === "production" && (u.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|0\.0\.0\.0)/.test(u.hostname))) throw bad("Use a public HTTPS endpoint.");
  }
  const t = await testConnection(body.provider, body.apiKey, body.model, body.baseUrl);
  if (!t.ok) throw bad(`Couldn't verify this connection: ${t.error}`, "connection_failed");
  const row = await saveAiConnection(userId, body);
  return { connection: row, model: t.model };
});
