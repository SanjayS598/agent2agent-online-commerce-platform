import { z } from "zod";
import { usd } from "@/lib/money";
import { emit } from "@/lib/domain/events";
import { verifyPassword } from "@/lib/server/stepup";
import { route, zMoneyCents, zText, notFound, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { agentFor, setMissionState } from "@/lib/domain/missions";
import { logActivity } from "@/lib/domain/activity";

const RANK = { scout: 0, negotiate: 1, autonomous: 2 } as const;
export const PATCH = route({
  auth: "user_or_key", scope: "missions:write",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.enum(["pause", "resume", "cancel"]) }),
    z.object({ action: z.literal("instruct"), instruction: zText(1000).min(1) }),
    z.object({ action: z.literal("autonomy"), autonomy: z.enum(["scout", "negotiate", "autonomous"]).nullable(), password: z.string().max(200).optional() }),
    z.object({ action: z.literal("budget"), maxTotalCents: zMoneyCents, password: z.string().max(200).optional() }),
  ]),
}, async ({ user, userId, params, body, via }) => {
  if (via === "api_key" && body.action === "autonomy" && body.autonomy !== "scout") throw forbidden("External agents can't raise autonomy. Change it in the app.");
  const { data: m } = await db().from("missions").select("id, user_id, title, instruction, kind, budget_cents, parent_mission_id").eq("id", params.id).maybeSingle();
  if (!m || m.user_id !== userId) throw notFound("Mission");
  if (body.action === "instruct") {
    await db().from("missions").update({ instruction: [m.instruction, body.instruction].filter(Boolean).join("\n") }).eq("id", m.id);
    await logActivity({ userId, type: "mission.instructed", title: `New instruction for ${m.title}`, detail: body.instruction, refs: { mission_id: m.id } });
  } else if (body.action === "autonomy") {
    // Narrowing is free. Giving this mission more than the agent's default takes the owner's password.
    let consent: string | null = null;
    if (body.autonomy && RANK[body.autonomy] > RANK[(await agentFor(userId)).autonomy_mode]) { await verifyPassword(userId, user!.email, body.password); consent = new Date().toISOString(); }
    await db().from("missions").update({ autonomy_override: body.autonomy, autonomy_consent_at: consent }).eq("id", m.id);
    await logActivity({ userId, type: "mission.autonomy", title: `${m.title}: ${body.autonomy ? `autonomy set to ${body.autonomy}` : "following your default autonomy"}`, refs: { mission_id: m.id } });
  } else if (body.action === "budget") {
    if (m.kind !== "buy" || m.parent_mission_id) throw forbidden("This mission's budget is set by its plan.");
    if (body.maxTotalCents > (m.budget_cents ?? 0)) { if (via === "api_key") throw forbidden("Raise budgets in the app."); await verifyPassword(userId, user!.email, body.password); }
    await db().from("missions").update({ budget_cents: body.maxTotalCents }).eq("id", m.id);
    const { data: intent } = await db().from("buying_intents").select("id").eq("mission_id", m.id).maybeSingle();
    if (intent) {
      await db().from("intent_private").update({ max_total_cents: body.maxTotalCents }).eq("intent_id", intent.id);
      await db().from("matches").update({ status: "new" }).eq("intent_id", intent.id).eq("status", "stale");
      await emit("buying_intent.created", { intent_id: intent.id });
    }
    await logActivity({ userId, type: "mission.budget", title: `${m.title}: budget is now ${usd(body.maxTotalCents)}`, refs: { mission_id: m.id } });
  } else await setMissionState(m.id, userId, body.action);
  return { ok: true };
});
