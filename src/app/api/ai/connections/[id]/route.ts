import { z } from "zod";
import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { deleteAiConnection, setDefaultAi } from "@/lib/domain/account";

export const PATCH = route({ body: z.object({ makeDefault: z.boolean().optional(), fallbackAuthorized: z.boolean().optional(), monthlyTokenBudget: z.number().int().min(1000).max(1_000_000_000).nullish(), status: z.enum(["active", "disabled"]).optional() }) }, async ({ userId, params, body }) => {
  const { data } = await db().from("ai_provider_connections").select("id").eq("id", params.id).eq("user_id", userId).maybeSingle();
  if (!data) throw notFound("Connection");
  if (body.makeDefault) await setDefaultAi(userId, params.id);
  if (body.makeDefault === false) await db().from("ai_provider_connections").update({ is_default: false }).eq("id", params.id);
  const p: Record<string, unknown> = {};
  if (body.fallbackAuthorized !== undefined) p.fallback_authorized = body.fallbackAuthorized;
  if (body.monthlyTokenBudget !== undefined) p.monthly_token_budget = body.monthlyTokenBudget;
  if (body.status) p.status = body.status;
  if (Object.keys(p).length) await db().from("ai_provider_connections").update(p).eq("id", params.id);
  return { ok: true };
});

export const DELETE = route({}, async ({ userId, params }) => { await deleteAiConnection(userId, params.id); return { ok: true }; });
