import { z } from "zod";
import { route, bad, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { testConnection } from "@/lib/ai/gateway";
import { decryptSecret } from "@/lib/security/crypto";
import { syncFloorsFor } from "@/lib/domain/selling";
import { deleteAiConnection, setDefaultAi } from "@/lib/domain/account";

export const PATCH = route({ rate: [30, 60], body: z.object({ makeDefault: z.boolean().optional(), fallbackAuthorized: z.boolean().optional(), monthlyTokenBudget: z.number().int().min(1000).max(1_000_000_000).nullish(), status: z.enum(["active", "disabled"]).optional(), retest: z.boolean().optional() }) }, async ({ userId, params, body }) => {
  const { data } = await db().from("ai_provider_connections").select("id, provider, model, base_url, credential_ciphertext").eq("id", params.id).eq("user_id", userId).maybeSingle();
  if (!data) throw notFound("Connection");
  if (body.retest) {
    const t = await testConnection(data.provider, data.credential_ciphertext ? decryptSecret(data.credential_ciphertext) : "", data.model, data.base_url);
    if (!t.ok) throw bad(`Still not working: ${t.error}`, "connection_failed");
    await db().from("ai_provider_connections").update({ status: "active", last_error: null }).eq("id", params.id);
  }
  if (body.makeDefault) await setDefaultAi(userId, params.id);
  if (body.makeDefault === false) await db().from("ai_provider_connections").update({ is_default: false }).eq("id", params.id);
  const p: Record<string, unknown> = {};
  if (body.fallbackAuthorized !== undefined) p.fallback_authorized = body.fallbackAuthorized;
  if (body.monthlyTokenBudget !== undefined) p.monthly_token_budget = body.monthlyTokenBudget;
  if (body.status) p.status = body.status;
  if (Object.keys(p).length) await db().from("ai_provider_connections").update(p).eq("id", params.id);
  await syncFloorsFor(userId); // whose AI the agent uses decides the seller fee
  return { ok: true };
});

export const DELETE = route({}, async ({ userId, params }) => { await deleteAiConnection(userId, params.id); return { ok: true }; });
