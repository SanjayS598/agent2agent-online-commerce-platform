import { z } from "zod";
import { route, zText, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { setAutonomy } from "@/lib/domain/account";
import { agentFor } from "@/lib/domain/missions";
import { verifyPassword } from "@/lib/server/stepup";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const agent = await agentFor(userId);
  return { agent: { id: agent.id, handle: agent.handle, name: agent.name, autonomy_mode: agent.autonomy_mode, status: agent.status } };
});

const RANK = { scout: 0, negotiate: 1, autonomous: 2 } as const;
export const PATCH = route({
  rate: [20, 60],
  body: z.object({ name: zText(60).min(2).optional(), autonomy: z.enum(["scout", "negotiate", "autonomous"]).optional(), password: z.string().max(200).optional() }),
}, async ({ user, userId, body, via }) => {
  if (via !== "session") throw forbidden();
  const agent = await agentFor(userId);
  if (body.name) await db().from("agents").update({ name: body.name }).eq("id", agent.id);
  if (body.autonomy && body.autonomy !== agent.autonomy_mode) {
    if (RANK[body.autonomy] > RANK[agent.autonomy_mode as keyof typeof RANK]) await verifyPassword(userId, user!.email, body.password);
    await setAutonomy(userId, body.autonomy);
  }
  return { ok: true };
});
