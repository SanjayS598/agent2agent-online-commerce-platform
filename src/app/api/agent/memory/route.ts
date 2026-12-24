import { z } from "zod";
import { route, zText, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { agentFor } from "@/lib/domain/missions";

const KINDS = ["category", "brand", "condition", "interest", "negotiation", "shipping", "location", "requirement", "spending_range", "rejected", "delivery", "other"] as const;

export const POST = route({ body: z.object({ kind: z.enum(KINDS), value: zText(200).min(1) }) }, async ({ userId, body }) => {
  const agent = await agentFor(userId);
  const { data, error } = await db().from("agent_preferences").upsert({ user_id: userId, agent_id: agent.id, kind: body.kind, value: body.value, source: "declared", confidence: 1 }, { onConflict: "user_id,kind,value" }).select("id").single();
  if (error) throw error;
  return { id: data.id };
});

export const DELETE = route({ body: z.object({ id: z.string().uuid().optional(), all: z.boolean().optional() }) }, async ({ userId, body }) => {
  if (body.all) { await db().from("agent_preferences").delete().eq("user_id", userId); return { ok: true }; }
  if (!body.id) throw notFound("Memory");
  const { data } = await db().from("agent_preferences").delete().eq("id", body.id).eq("user_id", userId).select("id");
  if (!data?.length) throw notFound("Memory");
  return { ok: true };
});
