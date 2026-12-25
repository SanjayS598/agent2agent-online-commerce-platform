import { z } from "zod";
import { route, zMoneyCents, zText, notFound, bad, conflict, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { createBuyMission } from "@/lib/domain/missions";
import { initiateNegotiation } from "@/lib/domain/negotiation/engine";
import { zPlace } from "@/lib/server/place";
import { recordSignal } from "@/lib/recs/engine";

const REASONS: Record<string, string> = {
  listing_unavailable: "That listing is no longer available.", self_dealing: "That's your own listing.", no_delivery: "The seller can't ship this, and it's too far to pick up.",
  agent_paused: "Your agent is paused. Resume your agent to negotiate.", already_negotiating: "Your agent is already negotiating for this item.",
  mission_not_live: "That mission isn't active.",
};

/** "Send agent": creates a focused buying mission and opens a negotiation on one listing. */
export const POST = route({
  auth: "user_or_key", scope: "negotiate", idempotent: true,
  body: z.object({ listingId: z.string().uuid(), maxTotalCents: zMoneyCents, targetCents: zMoneyCents.nullish(), instruction: zText(600).optional(), near: zPlace.optional(), radiusMiles: z.number().int().min(1).max(500).optional(), autonomy: z.enum(["scout", "negotiate", "autonomous"]).nullish() }),
}, async ({ userId, body, via }) => {
  if (via === "api_key" && body.autonomy && body.autonomy !== "negotiate") throw forbidden("External agents negotiate under your approval rules.");
  const { data: l } = await db().from("listings").select("id, title, product_key, category, status, seller_user_id, price_cents").eq("id", body.listingId).maybeSingle();
  if (!l) throw notFound("Listing");
  if (l.seller_user_id === userId) throw bad(REASONS.self_dealing, "self_dealing");
  if (l.status !== "active") throw conflict(REASONS.listing_unavailable, "listing_unavailable");
  void recordSignal(userId, "negotiate", { listingId: l.id, productKey: l.product_key, category: l.category, priceCents: l.price_cents });
  const { mission, intentId } = await createBuyMission(userId, {
    title: l.title, query: l.title, productKey: l.product_key, category: l.category, maxTotalCents: body.maxTotalCents, targetCents: body.targetCents ?? null,
    instruction: body.instruction, near: body.near, radiusMiles: body.radiusMiles, autonomy: body.autonomy ?? null, maxParallel: 1, expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
  });
  await db().from("buying_intents").update({ is_public_demand: false }).eq("id", intentId);
  const r = await initiateNegotiation({ intentId, listingId: l.id, source: "send_agent" });
  if (!r.ok) {
    await db().from("missions").update({ status: "CANCELED", status_reason: REASONS[r.code] ?? r.code }).eq("id", mission.id);
    throw conflict(REASONS[r.code] ?? "Couldn't start the negotiation.", r.code);
  }
  return { negotiationId: r.negotiationId, missionId: mission.id };
});
