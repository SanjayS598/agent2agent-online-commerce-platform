import { z } from "zod";
import { bad, route, zText } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { agentFor } from "@/lib/domain/missions";
import { logActivity } from "@/lib/domain/activity";
import { stateOf, zipPoint } from "@/lib/places";

/**
 * For someone who arrived on an offer link: a town and ZIP are all an agent needs to work out delivery and tax. Everything else
 * keeps its cautious default, so their agent negotiates and asks before buying.
 */
export const POST = route({ body: z.object({ city: zText(80).min(2, "Enter your city"), postalCode: z.string().regex(/^\d{5}$/, "Enter a 5 digit ZIP") }) }, async ({ userId, body, user }) => {
  if (user!.onboarded) return { ok: true };
  const at = zipPoint(body.postalCode), region = stateOf(body.postalCode);
  if (!at || !region) throw bad("We don't know that ZIP. Check it and try again.", "unknown_zip");
  const { data } = await db().from("profiles").update({ postal_code: body.postalCode, city: body.city, region, lat: Math.round(at[0] * 100) / 100, lng: Math.round(at[1] * 100) / 100, onboarding_step: 8, onboarding_completed_at: new Date().toISOString() })
    .eq("id", userId).is("onboarding_completed_at", null).select("id");
  if (data?.length) { const agent = await agentFor(userId); await logActivity({ userId, agentId: agent.id, type: "agent.ready", title: `${agent.name} is ready`, detail: "Your agent asks you before buying anything. You can change that in Agent settings.", tone: "positive" }); }
  return { ok: true };
});
