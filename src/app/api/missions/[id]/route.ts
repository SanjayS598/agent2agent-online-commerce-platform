import { z } from "zod";
import { route, zText, notFound, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { setMissionState } from "@/lib/domain/missions";
import { logActivity } from "@/lib/domain/activity";

export const PATCH = route({
  auth: "user_or_key", scope: "missions:write",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.enum(["pause", "resume", "cancel"]) }),
    z.object({ action: z.literal("instruct"), instruction: zText(1000).min(1) }),
    z.object({ action: z.literal("autonomy"), autonomy: z.enum(["scout", "negotiate", "autonomous"]).nullable() }),
  ]),
}, async ({ userId, params, body, via }) => {
  if (via === "api_key" && body.action === "autonomy" && body.autonomy !== "scout") throw forbidden("External agents can't raise autonomy. Change it in the app.");
  const { data: m } = await db().from("missions").select("id, user_id, title, instruction").eq("id", params.id).maybeSingle();
  if (!m || m.user_id !== userId) throw notFound("Mission");
  if (body.action === "instruct") {
    await db().from("missions").update({ instruction: [m.instruction, body.instruction].filter(Boolean).join("\n") }).eq("id", m.id);
    await logActivity({ userId, type: "mission.instructed", title: `New instruction for ${m.title}`, detail: body.instruction, refs: { mission_id: m.id } });
  } else if (body.action === "autonomy") {
    // A per-mission override can only narrow authority relative to the agent's mode (enforced again in effectiveAutonomy).
    await db().from("missions").update({ autonomy_override: body.autonomy }).eq("id", m.id);
  } else await setMissionState(m.id, userId, body.action);
  return { ok: true };
});
