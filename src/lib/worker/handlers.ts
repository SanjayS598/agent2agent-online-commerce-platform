import "server-only";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { logActivity, notify } from "@/lib/domain/activity";
import { matchIntent, matchItem, matchListing, notifyPassiveDemand } from "@/lib/domain/matching";
import { compareOffers, effectiveAutonomy, expireNegotiation, initiateNegotiation, runTurn } from "@/lib/domain/negotiation/engine";
import { applyTracking, commitDeal, completeTransaction, processPayment, processPayout, remindPickups, startFulfillment, cancelTransaction } from "@/lib/domain/transactions";
import { evaluateUpgrade, resumeMission, runAutoReductions, runUpgradePlans } from "@/lib/domain/missions";
import { adviseSellers } from "@/lib/domain/recommend";
import { scanWishlists } from "@/lib/domain/wishlist";
import { dueExternalScans, scanExternal } from "@/lib/domain/external";
import { syncPostings } from "@/lib/domain/postings";
import { closeStaleTalks } from "@/lib/domain/outside";
import { forgetOldSearches } from "@/lib/marketplaces/search";
import { deliverNotifications } from "@/lib/domain/delivery";
import { renewSandboxPlans } from "@/lib/domain/plans";
import { syncFloorsFor } from "@/lib/domain/selling";
import { onTrialNotice, sweepTrials } from "@/lib/domain/trial";
import { repricePro } from "@/lib/domain/pro-price";
import { sweepShipping } from "@/lib/domain/ship-sweep";
import { emit } from "@/lib/domain/events";
import { discoverTradeCycles } from "@/lib/domain/trading";
import { scanOpportunities } from "@/lib/domain/opportunities";
import { OPEN_NEGOTIATION } from "@/lib/domain/states";
import type { Agent, Mission, Negotiation } from "@/lib/domain/types";

type Handler = (p: Record<string, unknown>) => Promise<unknown>;
const s = (v: unknown) => String(v);

/** Buyer agent wake-up for a new match. Deterministic gates first; negotiation only if authorised. */
async function onMatch(p: Record<string, unknown>) {
  const { data: m } = await db().from("matches").select("*, buying_intents(*), listings(title, price_cents)").eq("id", s(p.match_id)).single();
  if (!m || !["new", "notified"].includes(m.status) || !m.listing_id) return;
  const intent = m.buying_intents;
  if (intent.status !== "active") return;
  const agent = (await db().from("agents").select("*").eq("id", intent.agent_id).single()).data as Agent;
  const mission = intent.mission_id ? ((await db().from("missions").select("*").eq("id", intent.mission_id).single()).data as Mission) : null;
  if (mission?.kind === "trade") return; // trades never auto-negotiate for cash
  const mode = effectiveAutonomy(agent, mission);
  if (mode === "scout" || agent.status !== "active") {
    if (m.status === "new") {
      await db().from("matches").update({ status: "notified" }).eq("id", m.id);
      await logActivity({ userId: intent.user_id, agentId: agent.id, type: "opportunity.match", title: `Found: ${m.listings.title} at ${usd(m.listings.price_cents)}`, detail: "Your agent only looks in Scout mode. Send your agent to negotiate when you're ready.", refs: { listing_id: m.listing_id, match_id: m.id, mission_id: mission?.id } });
      await notify({ userId: intent.user_id, priority: "info", title: `New match for ${intent.title}`, body: `${m.listings.title}, ${usd(m.listings.price_cents)}`, link: `/marketplace/${m.listing_id}`, groupKey: `match:${intent.id}` });
    }
    return;
  }
  const r = await initiateNegotiation({ intentId: intent.id, listingId: m.listing_id, matchId: m.id, source: "match" });
  if (!r.ok && r.code === "parallel_limit") await db().from("matches").update({ status: "notified" }).eq("id", m.id);
}

/** Periodic housekeeping: expirations, stale holds, auto price reductions, re-matching. */
async function tick() {
  const now = new Date().toISOString();
  const { data: expiredNegs } = await db().from("negotiations").select("*").in("status", OPEN_NEGOTIATION).lt("expires_at", now).limit(50);
  for (const n of expiredNegs ?? []) await expireNegotiation(n as Negotiation);
  const { data: stale } = await db().from("reservations").select("id").eq("status", "held").lt("expires_at", now).limit(50);
  for (const r of stale ?? []) await db().rpc("release_listing", { p_reservation: r.id, p_reason: "expired" });
  const { data: staleSpend } = await db().from("spending_reservations").select("id").eq("status", "held").lt("expires_at", now).limit(50);
  for (const r of staleSpend ?? []) await db().rpc("settle_spend", { p_reservation: r.id, p_status: "expired" });
  const { data: staleApprovals } = await db().from("approvals").select("id, transaction_id").eq("status", "pending").lt("expires_at", now).limit(50);
  for (const a of staleApprovals ?? []) {
    await db().from("approvals").update({ status: "expired" }).eq("id", a.id).eq("status", "pending");
    if (a.transaction_id) await cancelTransaction(a.transaction_id, "Approval window expired.");
  }
  const { data: expiredMissions } = await db().from("missions").select("id, user_id, title").in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING", "PAUSED"]).lt("expires_at", now).limit(50);
  for (const m of expiredMissions ?? []) {
    await db().from("missions").update({ status: "EXPIRED" }).eq("id", m.id);
    await db().from("buying_intents").update({ status: "expired" }).eq("mission_id", m.id).eq("status", "active");
    await notify({ userId: m.user_id, priority: "info", title: `Mission expired: ${m.title}`, link: `/missions/${m.id}` });
  }
  const { data: agents } = await db().from("agents").select("id").eq("status", "paused").lt("paused_until", now).limit(50);
  for (const a of agents ?? []) await db().from("agents").update({ status: "active", paused_until: null }).eq("id", a.id);
  await runAutoReductions();
  // Offers on hold whose wake-up was lost, for example while the agent was paused.
  const { data: held } = await db().from("negotiations").select("buyer_mission_id").eq("status", "CONDITIONALLY_ACCEPTED").lt("held_at", new Date(Date.now() - 60_000).toISOString()).not("buyer_mission_id", "is", null).limit(100);
  for (const id of new Set((held ?? []).map((n) => n.buyer_mission_id as string))) await compareOffers(id);
  await remindPickups();
  await closeStaleTalks();
  const every = (min: number) => Math.floor(Date.now() / (min * 60e3));
  await emit("notifications.deliver", {}, { dedupeKey: `deliver:${every(1)}` });
  await emit("postings.sync", {}, { dedupeKey: `postings:${every(1)}` });
  await emit("wishlist.scan", {}, { dedupeKey: `wish:${every(10)}` });
  await emit("shipping.sweep", {}, { dedupeKey: `ship:sweep:${every(60)}` });
  await emit("plans.tick", {}, { dedupeKey: `plans:${every(60)}` });
  for (const m of await dueExternalScans()) await emit("external.scan", { mission_id: m.id }, { dedupeKey: `ext:${m.id}:${m.bucket}` });
}

export const HANDLERS: Record<string, Handler> = {
  "listing.created": (p) => matchListing(s(p.listing_id)),
  "listing.updated": (p) => matchListing(s(p.listing_id), true),
  "inventory.match": (p) => matchItem(s(p.item_id)),
  "mission.compare": (p) => compareOffers(s(p.mission_id)),
  "buying_intent.created": (p) => matchIntent(s(p.intent_id)),
  "match.discovered": onMatch,
  "inventory.discoverable": (p) => notifyPassiveDemand(s(p.match_id)),
  "negotiation.turn": (p) => runTurn(s(p.negotiation_id), p.side as "buyer" | "seller"),
  "offer.received": (p) => runTurn(s(p.negotiation_id), p.side as "buyer" | "seller"),
  "transaction.commit": (p) => commitDeal(s(p.negotiation_id)),
  "payment.process": (p) => processPayment(s(p.transaction_id)),
  "payout.process": (p) => processPayout(s(p.transaction_id)),
  "wishlist.scan": (p) => scanWishlists(p.id ? s(p.id) : undefined),
  "external.scan": (p) => scanExternal(s(p.mission_id)),
  "postings.sync": (p) => syncPostings(p.listing_id ? s(p.listing_id) : undefined),
  "notifications.deliver": () => deliverNotifications(),
  "plans.tick": async () => { for (const id of await renewSandboxPlans()) await syncFloorsFor(id); await sweepTrials(); await runUpgradePlans(); await adviseSellers(); await forgetOldSearches(); },
  "shipping.sweep": () => sweepShipping(),
  "plan.reprice": (p) => repricePro(s(p.user_id)),
  "trial.notice": (p) => onTrialNotice(s(p.user_id), p.kind as "ending" | "ended"),
  "fulfillment.start": (p) => startFulfillment(s(p.transaction_id)),
  "shipment.advance": (p) => applyTracking(s(p.transaction_id), s(p.to)),
  "transaction.complete": (p) => completeTransaction(s(p.transaction_id)),
  "mission.resume": (p) => resumeMission(s(p.mission_id)),
  "upgrade.evaluate": (p) => evaluateUpgrade(s(p.transaction_id)),
  "trade.discover": () => discoverTradeCycles(),
  "opportunities.scan": () => scanOpportunities(),
  "system.tick": tick,
};
