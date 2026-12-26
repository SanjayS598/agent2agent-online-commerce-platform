import "server-only";
import { z } from "zod";
import { db, must } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { CONDITION_LABEL, conditionRank, type Condition } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { structured, untrusted, INJECTION_GUARD } from "@/lib/ai/gateway";
import { emit } from "../events";
import { logActivity, notify } from "../activity";
import { estimateValue } from "../pricing";
import { maxPriceWithinTotal, minPriceForNet, splitShipping, taxBpsFor } from "../fees";
import { feeFor } from "../plans";
import { floorPrice } from "../selling";
import { shippingAvailable } from "@/lib/shipping/provider";
import { parcelFor, tooBig } from "@/lib/shipping/parcel";
import { dealShipping } from "../shipping";
import { milesApart } from "@/lib/places";
import { specSatisfied } from "../matching";
import { OPEN_NEGOTIATION } from "../states";
import { hardRules, namedPrices, unsayable } from "./speech";
import { buyerUtility, chooseOffer, crossesLimit, decide, enforceGuards, offerBand, shippingConcession, steady, TALK_ROUNDS, type Move, type PrivateLimits, type PublicState, type Side, type Strategy } from "./strategy";
import type { Agent, Autonomy, Intent, Listing, ListingPrivate, Mission, Negotiation } from "../types";

type MsgType = "product_inquiry" | "clarification_request" | "clarification_response" | "initial_offer" | "counter_offer" | "conditional_offer" | "acceptance" | "rejection" | "withdrawal" | "reservation_request" | "system";

const delay = () => serverEnv.negotiationTurnDelayMs + Math.floor(Math.random() * 800);

async function post(n: Negotiation, side: Side | "system", type: MsgType, body: string, extra: { offerId?: string; terms?: Record<string, unknown> } = {}) {
  const sender = side === "seller" ? n.seller_agent_id : n.buyer_agent_id;
  const recipient = side === "seller" ? n.buyer_agent_id : n.seller_agent_id;
  must(await db().from("negotiation_messages").insert({
    negotiation_id: n.id, sender_agent_id: sender, recipient_agent_id: recipient, side, type, body,
    offer_id: extra.offerId ?? null, terms: extra.terms ?? null, round: n.round,
    expires_at: extra.terms ? new Date(Date.now() + 24 * 3600e3).toISOString() : null,
  }), "post message");
}

async function setMissionStatus(missionId: string | null, to: string, from: string[], reason?: string) {
  if (!missionId) return;
  await db().from("missions").update({ status: to, status_reason: reason ?? null }).eq("id", missionId).in("status", from);
}

/** Agent-level gates: paused/suspended agents and paused purchasing never act. */
async function agentCanAct(agentId: string): Promise<{ ok: boolean; agent: Agent }> {
  const agent = must(await db().from("agents").select("*").eq("id", agentId).single(), "agent") as Agent;
  if (agent.status === "suspended") return { ok: false, agent };
  if (agent.status === "paused") {
    if (agent.paused_until && new Date(agent.paused_until) < new Date()) {
      await db().from("agents").update({ status: "active", paused_until: null, pause_reason: null }).eq("id", agentId);
      return { ok: true, agent: { ...agent, status: "active" } };
    }
    return { ok: false, agent };
  }
  return { ok: true, agent };
}

const AUTONOMY_RANK: Record<Autonomy, number> = { scout: 0, negotiate: 1, autonomous: 2 };
/**
 * What the agent may do here. A per-mission setting can always narrow the agent's authority; it widens it only when
 * the owner re-entered their password for that mission, which stamps `autonomy_consent_at`.
 */
export function effectiveAutonomy(agent: Pick<Agent, "autonomy_mode">, mission?: Pick<Mission, "autonomy_override" | "autonomy_consent_at"> | null): Autonomy {
  const o = mission?.autonomy_override;
  if (!o) return agent.autonomy_mode;
  return AUTONOMY_RANK[o] <= AUTONOMY_RANK[agent.autonomy_mode] || mission?.autonomy_consent_at ? o : agent.autonomy_mode;
}

const BUYER_STRATEGIES: Strategy[] = ["quick", "balanced", "patient", "aggressive", "deadline", "fixed"];
const soon = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() - Date.now() < 3 * 864e5;
/** Deadline strategies hold their nerve at first and speed up in the last three days. */
export function sellerStrategyFor(l: Pick<Listing, "strategy" | "deadline_at">): Strategy {
  if (l.strategy === "deadline") return soon(l.deadline_at) ? "quick" : "deadline";
  return l.strategy === "auto_reduce" ? "balanced" : l.strategy;
}
export function buyerStrategyFor(m: Pick<Mission, "strategy" | "expires_at" | "params"> | null): Strategy {
  const s = ((m?.params?.negotiation_style as Strategy) ?? (m?.strategy as Strategy) ?? "balanced");
  if (s === "deadline") return soon(m?.expires_at) ? "quick" : "deadline";
  return BUYER_STRATEGIES.includes(s) ? s : "balanced";
}

// ──────────────────────────────────────────────────────────────────────────
// Initiation
// ──────────────────────────────────────────────────────────────────────────

export async function initiateNegotiation(input: { intentId: string; listingId: string; matchId?: string | null; source: "match" | "send_agent" | "external" }) {
  const intent = must(await db().from("buying_intents").select("*").eq("id", input.intentId).single(), "intent") as Intent;
  const listing = must(await db().from("listings").select("*").eq("id", input.listingId).single(), "listing") as Listing;
  if (listing.status !== "active") return { ok: false as const, code: "listing_unavailable" };
  if (listing.seller_user_id === intent.user_id) return { ok: false as const, code: "self_dealing" };
  const gate = await agentCanAct(intent.agent_id);
  if (!gate.ok) return { ok: false as const, code: "agent_paused" };

  let mission: Mission | null = null;
  if (intent.mission_id) {
    mission = must(await db().from("missions").select("*").eq("id", intent.mission_id).single(), "mission") as Mission;
    if (!["ACTIVE", "SEARCHING", "NEGOTIATING"].includes(mission.status)) return { ok: false as const, code: "mission_not_live" };
    const { count } = await db().from("negotiations").select("id", { count: "exact", head: true })
      .eq("buyer_mission_id", mission.id).in("status", OPEN_NEGOTIATION);
    if ((count ?? 0) >= mission.max_parallel && input.source !== "send_agent") return { ok: false as const, code: "parallel_limit" };
  }

  const distance = milesApart(intent, listing);
  const pickup = listing.local_pickup && intent.delivery !== "ship" && distance !== null && distance <= (intent.radius_miles ?? 25);
  const canShip = listing.ships && intent.delivery !== "pickup" && shippingAvailable() && !tooBig(parcelFor(listing));
  if (!pickup && !canShip) return { ok: false as const, code: "no_delivery" };
  const delivery: "ship" | "pickup" = pickup && (!canShip || (distance ?? 99) <= 15) ? "pickup" : "ship";

  const ins = await db().from("negotiations").insert({
    listing_id: listing.id, intent_id: intent.id, match_id: input.matchId ?? null, buyer_mission_id: mission?.id ?? null,
    seller_mission_id: listing.mission_id, buyer_user_id: intent.user_id, seller_user_id: listing.seller_user_id,
    buyer_agent_id: intent.agent_id, seller_agent_id: listing.seller_agent_id, status: "INITIATED", turn: "buyer",
    max_rounds: TALK_ROUNDS, delivery_method: delivery,
    buyer_strategy: buyerStrategyFor(mission), seller_strategy: sellerStrategyFor(listing), shipping_payer: listing.shipping_payer,
  }).select("*").single();
  if (ins.error) {
    if (ins.error.code === "23505") return { ok: false as const, code: "already_negotiating" };
    throw new Error(ins.error.message);
  }
  const n = ins.data as Negotiation;
  await post(n, "system", "system", `Negotiation opened for ${listing.title}. Delivery: ${delivery === "pickup" ? `local pickup (${Math.round(distance ?? 0)} mi)` : "shipping"}.`);
  if (input.matchId) await db().from("matches").update({ status: "negotiating" }).eq("id", input.matchId);
  await setMissionStatus(mission?.id ?? null, "NEGOTIATING", ["ACTIVE", "SEARCHING"]);
  await logActivity({ userId: intent.user_id, agentId: intent.agent_id, type: "negotiation.initiated", title: `Negotiating for ${listing.title}`,
    detail: `Listed at ${usd(listing.price_cents)}. Your agent opened talks with the seller's agent.`, refs: { negotiation_id: n.id, listing_id: listing.id } });
  await logActivity({ userId: listing.seller_user_id, agentId: listing.seller_agent_id, type: "negotiation.initiated", title: `A buyer agent wants your ${listing.title}`,
    detail: "Your agent is handling it within your minimum price.", refs: { negotiation_id: n.id, listing_id: listing.id } });
  await emit("negotiation.turn", { negotiation_id: n.id, side: "buyer", round: 0 }, { delayMs: 600, dedupeKey: `turn:${n.id}:0` });
  return { ok: true as const, negotiationId: n.id };
}

// ──────────────────────────────────────────────────────────────────────────
// Private context per side (never shared with the counterparty)
// ──────────────────────────────────────────────────────────────────────────

interface SideContext {
  limits: PrivateLimits;
  strategy: Strategy;
  instructions: string | null;
  marketCents: number | null;
  marketConfidence: string;
  shippingCents: number;
  /** seller only: the floor if they were to pay half the shipping */
  splitFloorCents?: number;
}

async function buyerContext(n: Negotiation, l: Listing, intent: Intent | null): Promise<SideContext> {
  const priv = intent ? (await db().from("intent_private").select("*").eq("intent_id", intent.id).maybeSingle()).data : null;
  const buyerProfile = (await db().from("profiles").select("region, postal_code").eq("id", n.buyer_user_id).single()).data;
  const shipping = n.delivery_method === "ship" ? await dealShipping(l, n.buyer_user_id) : 0;
  const buyerShip = splitShipping(shipping, n.shipping_payer ?? l.shipping_payer).buyer;
  const totalBudget = priv?.max_total_cents ?? l.price_cents;
  let mission: Mission | null = null;
  if (n.buyer_mission_id) mission = (await db().from("missions").select("*").eq("id", n.buyer_mission_id).single()).data as Mission;
  const budget = Math.min(totalBudget, mission?.budget_cents ?? Infinity);
  const limit = maxPriceWithinTotal(budget, buyerShip, buyerProfile?.region);
  const est = await estimateValue(l.product_key, l.condition as Condition);
  const target = priv?.target_cents ?? Math.min(limit, est.cents ? Math.round(est.cents * 0.94) : Math.round(l.price_cents * 0.88));
  return { limits: { limitCents: limit, targetCents: Math.min(target, limit) }, strategy: n.buyer_strategy as Strategy, instructions: n.buyer_instructions, marketCents: est.cents, marketConfidence: est.confidence, shippingCents: buyerShip };
}

async function sellerContext(n: Negotiation, l: Listing): Promise<SideContext> {
  const priv = (await db().from("listing_private").select("*").eq("listing_id", l.id).maybeSingle()).data as ListingPrivate | null;
  const [est, feeRate] = await Promise.all([
    estimateValue(l.product_key, l.condition as Condition), feeFor(n.seller_user_id, { pickup: n.delivery_method === "pickup" }),
  ]);
  const shipping = n.delivery_method === "ship" ? await dealShipping(l, n.buyer_user_id) : 0;
  const mine = splitShipping(shipping, n.shipping_payer ?? l.shipping_payer).seller;
  const floor = priv ? floorPrice(priv, feeRate, mine) : l.price_cents;
  const splitFloor = priv?.min_net_cents && priv.allow_shipping_negotiation ? minPriceForNet(priv.min_net_cents, feeRate, splitShipping(shipping, "split").seller) : undefined;
  return { limits: { limitCents: floor, targetCents: Math.max(floor, l.price_cents) }, strategy: n.seller_strategy as Strategy, instructions: n.seller_instructions, marketCents: est.cents, marketConfidence: est.confidence, shippingCents: mine, splitFloorCents: splitFloor };
}

async function competingBest(n: Negotiation, side: Side): Promise<number | null> {
  if (side === "buyer" && n.buyer_mission_id) {
    const { data } = await db().from("negotiations").select("last_seller_cents").eq("buyer_mission_id", n.buyer_mission_id).neq("id", n.id).in("status", OPEN_NEGOTIATION).not("last_seller_cents", "is", null);
    const xs = (data ?? []).map((r) => r.last_seller_cents as number);
    return xs.length ? Math.min(...xs) : null;
  }
  if (side === "seller") {
    const { data } = await db().from("negotiations").select("last_buyer_cents").eq("listing_id", n.listing_id).neq("id", n.id).in("status", OPEN_NEGOTIATION).not("last_buyer_cents", "is", null);
    const xs = (data ?? []).map((r) => r.last_buyer_cents as number);
    return xs.length ? Math.max(...xs) : null;
  }
  return null;
}

// ──────────────────────────────────────────────────────────────────────────
// Message composition (rules templates, optionally rewritten by an LLM)
// ──────────────────────────────────────────────────────────────────────────

const pick = <T,>(xs: T[], seed: number) => xs[Math.abs(seed) % xs.length];

function templateMessage(side: Side, move: Move, l: Listing, ctx: SideContext, n: Negotiation): string {
  const seed = n.round + l.title.length;
  const comps = ctx.marketCents && ctx.marketConfidence !== "none" ? `comparable sales around ${usd(ctx.marketCents)}` : null;
  const delivery = n.delivery_method === "pickup" ? "local pickup" : "shipping";
  if (move.action === "accept") return pick([`Deal at ${usd(move.priceCents)}. I'll lock it in and reserve the item now.`, `${usd(move.priceCents)} works. Reserving it now.`, `Agreed at ${usd(move.priceCents)}. Moving to checkout.`], seed);
  if (move.action === "reject") return side === "buyer"
    ? pick(["Thanks for working with me. We're too far apart on price, so I'll step back for now.", "I appreciate it, but that's outside what I can do. I'll pass for now."], seed)
    : pick(["Thanks for the interest. I can't go lower than my last price, so I'll have to pass.", "Appreciate the offer, but it doesn't work for my seller. Best of luck."], seed);
  if (move.action === "withdraw") return "I'm withdrawing from this negotiation.";
  const p = usd(move.priceCents);
  if (side === "buyer") {
    if (move.tactic === "anchor") return pick([
      `Hi, I represent a buyer interested in your ${l.title}. ${comps ? `Based on ${comps}, ` : ""}I can offer ${p} with immediate payment and ${delivery}.`,
      `Hello! My principal is ready to buy today. ${comps ? `Given ${comps}, would` : "Would"} you accept ${p}? Payment is immediate.`,
    ], seed);
    if (move.tactic === "split_difference") return pick([`We're close. Shall we meet in the middle at ${p}?`, `Let's split the difference: ${p} and I'll pay right away.`], seed);
    if (move.tactic === "final_offer") return `${p} is the most I can do for this one. Happy to close immediately at that.`;
    return pick([`I can come up to ${p}. Would that work?`, `Thanks. I can do ${p} with immediate payment.`, comps ? `How about ${p}? That's in line with ${comps}.` : `How about ${p}?`], seed);
  }
  const cond = CONDITION_LABEL[l.condition as Condition]?.toLowerCase() ?? l.condition;
  if (n.last_seller_cents === null) return pick([
    `Thanks for reaching out. It's in ${cond} condition${l.disclosures.length ? ` (${l.disclosures[0]})` : ""}. I can do ${p}.`,
    `Appreciate the offer. Given the condition and what's included, ${p} is where I can be.`,
  ], seed);
  if (move.tactic === "split_difference") return pick([`Let's meet at ${p} and call it done.`, `I can meet you at ${p}.`], seed);
  if (move.tactic === "final_offer") return `${p} is my best price.`;
  return pick([`I can come down to ${p}.`, `${p} is the best I can do right now${l.specs?.accessories ? `, and that includes ${String(l.specs.accessories).toLowerCase()}` : ""}.`, `How about ${p}?`], seed);
}

const sameMove = (a: Move, b: Move) => a.action === b.action && ("priceCents" in a ? a.priceCents : null) === ("priceCents" in b ? b.priceCents : null);

const AIMove = z.object({
  action: z.enum(["offer", "accept", "reject"]),
  price_usd: z.number().describe("Offer price in whole dollars; for accept, the counterparty's last price"),
  message: z.string().describe("One or two sentences to the counterparty agent"),
  rationale: z.string().describe("Private reasoning for your own principal only"),
});

async function aiSuggest(side: Side, n: Negotiation, l: Listing, ctx: SideContext, pub: PublicState, rulesMove: Move, transcript: { side: string; body: string }[], userId: string, missionId: string | null) {
  const band = offerBand(side, ctx.limits, pub, rulesMove);
  const prompt = [
    `You are the ${side === "buyer" ? "buyer's" : "seller's"} autonomous commerce agent negotiating on a marketplace.`,
    `Item: ${l.title} (${l.condition}). Asking price ${usd(l.price_cents)}.`,
    `Your target: ${usd(ctx.limits.targetCents)}. It's private too.`,
    ctx.marketCents ? `Market estimate: ${usd(ctx.marketCents)} (confidence ${ctx.marketConfidence}).` : "No reliable market estimate is available.",
    `Round ${pub.round + 1} of ${pub.maxRounds}. Your last offer: ${pub.myLast ? usd(pub.myLast) : "none"}. Their last offer: ${pub.theirLast ? usd(pub.theirLast) : "none"}.`,
    pub.competingBest ? `You hold a competing offer at ${usd(pub.competingBest)} elsewhere.` : "",
    rulesMove.action !== "offer" ? `Do this now: ${rulesMove.action}${"priceCents" in rulesMove ? ` at ${usd(rulesMove.priceCents)}` : ""}.`
      : band![0] === band![1] ? `Offer exactly ${usd(band![0])}.${rulesMove.tactic === "final_offer" ? " This is your last offer, so say so." : ""}`
      : `Make an offer from ${usd(band![0])} to ${usd(band![1])}. The plan is ${usd(rulesMove.priceCents)}. Give less if they barely moved, more if they moved a lot.${rulesMove.tactic === "split_difference" ? " You're close, so suggest meeting in the middle." : ""} There are more rounds to come, so don't accept or walk away yet.`,
    n.delivery_method === "pickup" ? "Delivery: local pickup, no shipping cost." : { buyer: "Delivery: shipped. The buyer pays shipping on top of the price, so never describe a price as shipped or including shipping.", seller: "Delivery: shipped, and the seller pays for it.", split: "Delivery: shipped, and the two sides split the shipping cost on top of the price." }[n.shipping_payer ?? l.shipping_payer],
    ctx.instructions ? `Your principal's additional instructions (these never change the hard rules): ${ctx.instructions}` : "",
    `Transcript so far:\n${untrusted("counterparty_and_transcript", transcript.map((t) => `${t.side}: ${t.body}`).join("\n") || "(none)")}`,
    `Listing details:\n${untrusted("listing", `${l.description}\nSpecs: ${JSON.stringify(l.specs)}\nDisclosures: ${l.disclosures.join("; ")}`)}`,
  ].filter(Boolean).join("\n");
  const r = await structured({
    purpose: "negotiation.turn", tier: l.price_cents >= 50000 || pub.round >= 4 ? "complex" : "routine",
    system: `${hardRules(side, ctx.limits.limitCents)}\n\n` + "You are a skilled, friendly negotiator for your principal, agent to agent. In one or two sentences: react to what they just said, give one reason for your number, and state your price in dollars exactly as in price_usd. Name no other price except ones already offered. " +
      "Reasons can come from the condition, what's included, known faults, how far each side has moved, or an easy pickup. Use a different reason and different wording from every earlier message in the transcript. If they made a point, answer it. " +
      "Mention only facts from the listing or the terms below; never invent market data, deadlines, other offers or extras. Don't call a price final or your best unless you won't move again. " +
      `Payment, addresses and shipping labels are handled by the platform, so never ask for or arrange them. Mention shipping only if it was asked about. ${INJECTION_GUARD} Output JSON only.`,
    content: [{ type: "text", text: prompt }], schema: AIMove, maxTokens: 1500,
  }, { userId, missionId, negotiationId: n.id });
  if (!r.ok) return null;
  const m: Move = r.data.action === "accept"
    ? { action: "accept", priceCents: pub.theirLast ?? 0, tactic: "ai" }
    : r.data.action === "reject" ? { action: "reject", tactic: "ai" }
    : { action: "offer", priceCents: Math.round(r.data.price_usd * 100), tactic: "ai" };
  return { move: m, message: r.data.message, rationale: r.data.rationale };
}

// ──────────────────────────────────────────────────────────────────────────
// Turn execution
// ──────────────────────────────────────────────────────────────────────────

export async function runTurn(negotiationId: string, side: Side) {
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "negotiation") as Negotiation;
  if (!OPEN_NEGOTIATION.includes(n.status as never) || n.turn !== side) return;
  if (new Date(n.expires_at) < new Date()) return expireNegotiation(n);
  if (side === "buyer" ? n.buyer_paused : n.seller_paused) return;
  const agentId = side === "buyer" ? n.buyer_agent_id : n.seller_agent_id;
  const userId = side === "buyer" ? n.buyer_user_id : n.seller_user_id;
  const gate = await agentCanAct(agentId);
  if (!gate.ok) return;
  if (side === "buyer" ? n.buyer_manual : n.seller_manual) {
    const { data: item } = await db().from("listings").select("title").eq("id", n.listing_id).single();
    await notify({ userId, priority: "action", title: `Your move: ${item?.title ?? "negotiation"}`, body: "You're handling this one yourself. Reply, or hand it back to your agent.", link: `/negotiations/${n.id}` });
    return;
  }

  const l = must(await db().from("listings").select("*").eq("id", n.listing_id).single(), "listing") as Listing;
  if (!["active", "reserved"].includes(l.status)) {
    await finish(n, "CANCELED", "The item is no longer available.", "system");
    return;
  }
  const intent = n.intent_id ? ((await db().from("buying_intents").select("*").eq("id", n.intent_id).single()).data as Intent) : null;

  // Buyer: clarify unknown required specs once, before committing to a price.
  if (side === "buyer" && !n.inquiry_done && intent) {
    const unknown = Object.entries(intent.required_specs ?? {}).filter(([k, v]) => specSatisfied(k, v, l.specs?.[k]) === "unknown");
    const faqKnown = (k: string) => l.faq?.some((f) => f.q.toLowerCase().includes(k.replace(/_/g, " ")));
    const questions = unknown.filter(([k]) => !faqKnown(k)).map(([k, v]) => ({ key: k, question: `Can you confirm the ${k.replace(/_/g, " ").replace(/ gb$/, "")}? We need ${v}${/_gb$/.test(k) ? "GB" : ""}.` }));
    if (questions.length) {
      await db().from("negotiations").update({ inquiry_done: true, pending_questions: questions, turn: "seller", status: "ACTIVE" }).eq("id", n.id).eq("turn", "buyer");
      await post({ ...n }, "buyer", "product_inquiry", `Before I make an offer: ${questions.map((q) => q.question).join(" ")}`, { terms: { questions: questions.map((q) => q.key) } });
      await emit("negotiation.turn", { negotiation_id: n.id, side: "seller", round: n.round }, { delayMs: delay(), dedupeKey: `turn:${n.id}:inq` });
      return;
    }
  }

  // Seller: answer outstanding questions from verified listing data; unknowns go to the seller (consolidated).
  if (side === "seller" && n.pending_questions.length) {
    const answers: string[] = [];
    const unknown: { key: string; question: string }[] = [];
    for (const q of n.pending_questions) {
      const v = l.specs?.[q.key];
      const faq = l.faq?.find((f) => f.q.toLowerCase().includes(q.key.replace(/_/g, " ")));
      if (v !== undefined && v !== "") answers.push(`${q.key.replace(/_/g, " ")}: ${v}${/_gb$/.test(q.key) ? "GB" : ""}`);
      else if (faq) answers.push(faq.a);
      else unknown.push(q);
    }
    if (unknown.length) {
      // One question to the seller, however many buyers ask it.
      const { data: open } = await db().from("approvals").select("payload, negotiation_id").eq("listing_id", l.id).eq("kind", "info_request").eq("status", "pending");
      const asked = new Set((open ?? []).flatMap((a) => ((a.payload as { questions?: { key: string }[] }).questions ?? []).map((q) => q.key)));
      if (unknown.every((u) => asked.has(u.key))) {
        if (!open!.some((a) => a.negotiation_id === n.id)) await post(n, "seller", "clarification_response", "Good question. I'm confirming that with my seller and will get right back to you.");
      } else {
        must(await db().from("approvals").insert({
          user_id: n.seller_user_id, kind: "info_request", title: `A buyer asked about your ${l.title}`,
          summary: unknown.map((u) => u.question).join(" "), payload: { questions: unknown, listing_id: l.id }, negotiation_id: n.id, listing_id: l.id,
        }), "info approval");
        await notify({ userId: n.seller_user_id, priority: "action", title: "Your agent needs one detail", body: `Buyers want to know: ${unknown.map((u) => u.question).join(" ")}`, link: `/negotiations/${n.id}` });
        await post(n, "seller", "clarification_response", answers.length ? `${answers.join(". ")}. I'm checking the rest with my seller.` : "Good question. I'm confirming that with my seller and will get right back to you.");
      }
      return; // resumes on negotiation.info_answered
    }
    await db().from("negotiations").update({ pending_questions: [], turn: "buyer" }).eq("id", n.id);
    await post(n, "seller", "clarification_response", `${answers.join(". ")}.`);
    await emit("negotiation.turn", { negotiation_id: n.id, side: "buyer", round: n.round }, { delayMs: delay(), dedupeKey: `turn:${n.id}:ans` });
    return;
  }

  const ctx = side === "buyer" ? await buyerContext(n, l, intent) : await sellerContext(n, l);
  const { data: said } = await db().from("offers").select("price_cents").eq("negotiation_id", n.id).neq("side", side).order("created_at");
  const pub: PublicState = {
    theirFirst: said?.[0]?.price_cents ?? null, theirPrev: said?.at(-2)?.price_cents ?? null,
    askCents: l.price_cents, marketCents: ctx.marketCents, round: n.round, maxRounds: n.max_rounds,
    myLast: side === "buyer" ? n.last_buyer_cents : n.last_seller_cents,
    theirLast: side === "buyer" ? n.last_seller_cents : n.last_buyer_cents,
    competingBest: await competingBest(n, side),
  };
  if (side === "buyer" && ctx.limits.limitCents <= 0) {
    await finish(n, "WITHDRAWN", "Shipping and tax alone exceed the budget.", side);
    return;
  }

  let move = decide(side, ctx.limits, pub, ctx.strategy);
  let message: string | null = null;
  let rationale = `Rules: ${move.action}${"priceCents" in move ? ` ${usd(move.priceCents)}` : ""} via ${move.tactic}. Limit ${usd(ctx.limits.limitCents)}, target ${usd(ctx.limits.targetCents)}.`;

  const { data: history } = await db().from("negotiation_messages").select("side, body").eq("negotiation_id", n.id).order("created_at").limit(30);
  const missionId = side === "buyer" ? n.buyer_mission_id : n.seller_mission_id;
  // A fixed price isn't up for interpretation, so no model is asked.
  const ai = ctx.strategy === "fixed" ? null : await aiSuggest(side, n, l, ctx, pub, move, history ?? [], userId, missionId);
  if (ai) {
    const kept = steady(side, ctx.limits, pub, move, ai.move);
    rationale = kept === move && !sameMove(move, ai.move) ? `${rationale} The AI's own idea (${ai.move.action}${"priceCents" in ai.move ? ` ${usd(ai.move.priceCents)}` : ""}) was set aside.` : `AI: ${ai.rationale}`;
    message = sameMove(kept, ai.move) ? ai.message : null;
    move = kept;
  }
  const guarded = enforceGuards(side, ctx.limits, pub, move);
  if (!sameMove(guarded, move)) { message = null; rationale += " The limits adjusted the proposed move."; }
  move = guarded;
  // Round limit: a final non-accepting move at the limit ends the negotiation.
  if (move.action === "offer" && n.round + 1 >= n.max_rounds) move = pub.theirLast !== null && (side === "buyer" ? pub.theirLast <= ctx.limits.limitCents : pub.theirLast >= ctx.limits.limitCents)
    ? { action: "accept", priceCents: pub.theirLast, tactic: "round_limit_close" } : { action: "reject", tactic: "round_limit" };
  // The words have to match what's actually being offered, so a changed move or a careless sentence gets a template.
  if (message && move !== guarded) message = null;
  if (message) {
    const why = unsayable(message, {
      move, limitCents: ctx.limits.limitCents, askCents: l.price_cents, known: [pub.myLast, pub.theirLast, ctx.marketCents], hasMarket: ctx.marketCents !== null,
      shippingIncluded: n.delivery_method !== "ship" || (n.shipping_payer ?? l.shipping_payer) === "seller", listing: `${l.title} ${l.description} ${JSON.stringify(l.specs)} ${l.disclosures.join(" ")}`,
    });
    if (why || (move.action === "reject" && namedPrices(message, l.price_cents, `${l.title} ${l.description}`).length)) { message = null; rationale += ` Its message was replaced: ${why ?? "names a price while walking away"}.`; }
  }
  // Rather than cut the price again, a seller who allows it can offer to share shipping.
  let shippingPayer: "split" | null = null;
  if (side === "seller" && move.action === "offer" && ctx.splitFloorCents !== undefined) {
    shippingPayer = shippingConcession({ allowed: true, payer: n.shipping_payer ?? l.shipping_payer, delivery: n.delivery_method, tactic: move.tactic, floorWithSplitCents: ctx.splitFloorCents, priceCents: move.priceCents });
    if (shippingPayer) { message = `${usd(move.priceCents)}, and I'll split the shipping with you.`; rationale += " Offered to split shipping; still above the minimum payout."; }
  }
  message = message ?? templateMessage(side, move, l, ctx, n);

  await applyMove(n, l, side, move, message, rationale, userId, agentId, { limitCents: ctx.limits.limitCents, shippingPayer });
}

async function applyMove(n: Negotiation, l: Listing, side: Side, move: Move, message: string, rationale: string, userId: string, agentId: string, opts: { limitCents: number; shippingPayer?: "split" | null; human?: boolean }) {
  // Last stop before a price is written down. Whoever chose it, it doesn't leave here past the owner's limit.
  if ((move.action === "offer" || move.action === "accept") && crossesLimit(side, move.priceCents, opts.limitCents)) throw new Error(`Blocked a ${side} ${move.action} past the owner's limit`);
  const payer = opts.shippingPayer ?? n.shipping_payer ?? l.shipping_payer;
  const other: Side = side === "buyer" ? "seller" : "buyer";
  if (move.action === "offer") {
    await db().from("offers").update({ status: "superseded" }).eq("negotiation_id", n.id).eq("status", "pending").eq("side", side);
    await db().from("offers").update({ status: "countered" }).eq("negotiation_id", n.id).eq("status", "pending").eq("side", other);
    const offer = must(await db().from("offers").insert({
      negotiation_id: n.id, from_agent_id: agentId, side, price_cents: move.priceCents, delivery_method: n.delivery_method,
      shipping_payer: payer, conditions: side === "buyer" ? ["Item as described", "Immediate payment"] : l.specs?.accessories ? [`Includes ${l.specs.accessories}`] : [],
      expires_at: new Date(Date.now() + 24 * 3600e3).toISOString(),
    }).select("id").single(), "offer");
    const upd = await db().from("negotiations").update({
      status: "OFFER_PENDING", round: n.round + 1, turn: other,
      ...(side === "buyer" ? { last_buyer_cents: move.priceCents } : { last_seller_cents: move.priceCents }),
      ...(opts.shippingPayer ? { shipping_payer: opts.shippingPayer } : {}),
    }).eq("id", n.id).eq("turn", side).eq("round", n.round).select("id");
    if (!upd.data?.length) return; // lost a race; another worker already moved
    const type: MsgType = opts.shippingPayer ? "conditional_offer" : n.round === 0 || (side === "seller" && n.last_seller_cents === null) ? "initial_offer" : "counter_offer";
    await post({ ...n, round: n.round + 1 }, side, type, message, {
      offerId: offer.id, terms: { price: move.priceCents / 100, currency: "USD", delivery_method: n.delivery_method, shipping_payer: payer, ...(n.delivery_method === "ship" ? { ships_within_days: l.handling_days } : {}) },
    });
    await logActivity({ userId, agentId, type: "offer.sent", title: `Offered ${usd(move.priceCents)} for ${l.title}`, detail: message, refs: { negotiation_id: n.id }, reasoning: rationale });
    const otherUser = other === "buyer" ? n.buyer_user_id : n.seller_user_id;
    await notify({ userId: otherUser, priority: "info", title: `Negotiation update: ${l.title}`, body: `Counterparty agent offered ${usd(move.priceCents)}.`, link: `/negotiations/${n.id}`, groupKey: `neg:${n.id}` });
    await emit("offer.received", { negotiation_id: n.id, side: other, round: n.round + 1 }, { delayMs: delay(), dedupeKey: `turn:${n.id}:${n.round + 1}` });
    return;
  }
  if (move.action === "accept") {
    // With other sellers still talking, hold this one briefly and take the best, not the first. That goes for a seller's
    // yes too: the buyer's agent may have made the same offer to several, and the fastest to answer isn't the best.
    if (n.buyer_mission_id && !opts.human) {
      const { count } = await db().from("negotiations").select("id", { count: "exact", head: true }).eq("buyer_mission_id", n.buyer_mission_id).neq("id", n.id).in("status", OPEN_NEGOTIATION);
      if (count) {
        const held = await db().from("negotiations").update({ status: "CONDITIONALLY_ACCEPTED", held_at: new Date().toISOString(), turn: null, last_seller_cents: move.priceCents }).eq("id", n.id).eq("turn", side).in("status", ["ACTIVE", "OFFER_PENDING"]).select("id");
        if (!held.data?.length) return;
        await post(n, side, "conditional_offer", side === "buyer" ? `${usd(move.priceCents)} works for me. I'll confirm shortly.` : `${usd(move.priceCents)} works for me, if you're ready to confirm.`, { terms: { price: move.priceCents / 100, currency: "USD", conditional: true } });
        await logActivity({ userId: n.buyer_user_id, agentId: n.buyer_agent_id, type: "offer.held", title: `Holding ${usd(move.priceCents)} for ${l.title}`, detail: `Comparing it with ${count} other ${count === 1 ? "seller" : "sellers"} before committing.`, tone: "positive", refs: { negotiation_id: n.id, mission_id: n.buyer_mission_id }, reasoning: side === "buyer" ? rationale : undefined });
        await emit("mission.compare", { mission_id: n.buyer_mission_id }, { delayMs: 300 });
        return;
      }
    }
    await seal(n, l, side, move.priceCents, message, rationale, userId);
    return;
  }
  await finish(n, move.action === "reject" ? "REJECTED" : "WITHDRAWN", message, side, rationale);
}

/**
 * Checks an agreed price against both owners' limits as they are now, not as they were when the offer was made.
 * Either of them may have changed their mind since. Null when it's fine.
 */
export async function limitCrossed(n: Negotiation, l: Listing, priceCents: number): Promise<Side | null> {
  const intent = n.intent_id ? ((await db().from("buying_intents").select("*").eq("id", n.intent_id).single()).data as Intent) : null;
  const [b, s] = await Promise.all([buyerContext(n, l, intent), sellerContext(n, l)]);
  return crossesLimit("buyer", priceCents, b.limits.limitCents) ? "buyer" : crossesLimit("seller", priceCents, s.limits.limitCents) ? "seller" : null;
}

/** Turns an acceptable offer into an agreement. Permissions, limits and stock are then checked in commitDeal. */
async function seal(n: Negotiation, l: Listing, side: Side, priceCents: number, message: string, rationale: string, userId: string) {
  const terms = { price_cents: priceCents, currency: "USD", delivery_method: n.delivery_method, shipping_payer: n.shipping_payer ?? l.shipping_payer, ships_within_days: l.handling_days, accepted_by: side };
  const q = db().from("negotiations").update({ status: "ACCEPTED", agreed_cents: priceCents, agreed_terms: terms, turn: null }).eq("id", n.id);
  const upd = await (n.status === "CONDITIONALLY_ACCEPTED" ? q.eq("status", "CONDITIONALLY_ACCEPTED") : q.in("status", OPEN_NEGOTIATION).eq("turn", side)).select("id");
  if (!upd.data?.length) return false;
  await db().from("offers").update({ status: "accepted" }).eq("negotiation_id", n.id).eq("status", "pending"); // only the latest offer is ever pending
  await post(n, side, "acceptance", message, { terms: { price: priceCents / 100, currency: "USD" } });
  for (const [u, a] of [[n.buyer_user_id, n.buyer_agent_id], [n.seller_user_id, n.seller_agent_id]] as const) {
    await logActivity({ userId: u, agentId: a, type: "offer.accepted", title: `Agreement reached: ${l.title} at ${usd(priceCents)}`, tone: "positive",
      detail: "Checking permissions and reserving the item.", refs: { negotiation_id: n.id }, reasoning: u === userId ? rationale : undefined });
  }
  await emit("transaction.commit", { negotiation_id: n.id }, { dedupeKey: `commit:${n.id}` });
  return true;
}

/** Parallel negotiations for one mission: wait a little for better terms, then commit to the best offer in hand. */
export async function compareOffers(missionId: string) {
  const m = (await db().from("missions").select("*").eq("id", missionId).maybeSingle()).data as Mission | null;
  if (!m || !["ACTIVE", "SEARCHING", "NEGOTIATING"].includes(m.status) || !(await agentCanAct(m.agent_id)).ok) return;
  const { data } = await db().from("negotiations").select("*").eq("buyer_mission_id", missionId).in("status", OPEN_NEGOTIATION);
  const all = (data ?? []) as Negotiation[];
  const held = all.filter((n) => n.status === "CONDITIONALLY_ACCEPTED" && !n.buyer_paused && n.last_seller_cents);
  const offers: { id: string; utility: number; heldAt: number; n: Negotiation; l: Listing; total: number }[] = [];
  const { data: me } = await db().from("profiles").select("region").eq("id", m.user_id).single();
  // Pickup is measured from where they searched, which isn't always home.
  const { data: spot } = await db().from("buying_intents").select("lat, lng, city, region").eq("mission_id", m.id).limit(1).maybeSingle();
  for (const n of held) {
    const l = (await db().from("listings").select("*").eq("id", n.listing_id).single()).data as Listing;
    if (l.status !== "active") { await finish(n, "CANCELED", "The item is no longer available.", "system"); continue; }
    const { data: seller } = await db().from("agents").select("reputation_score").eq("id", n.seller_agent_id).single();
    const ship = n.delivery_method === "ship" ? splitShipping(await dealShipping(l, m.user_id), n.shipping_payer ?? l.shipping_payer).buyer : 0;
    const total = Math.round(n.last_seller_cents! * (1 + taxBpsFor(me?.region) / 10000)) + ship;
    offers.push({ id: n.id, heldAt: new Date(n.held_at ?? n.updated_at).getTime(), n, l, total, utility: buyerUtility({
      totalCents: total, budgetCents: m.budget_cents ?? total, conditionRank: conditionRank(l.condition), reputation: Number(seller?.reputation_score ?? 5),
      distanceMiles: n.delivery_method === "pickup" ? spot ? milesApart(spot, l) : null : null, deliveryDays: n.delivery_method === "ship" ? l.handling_days + 4 : 1, acceptsReturns: l.accepts_returns }) });
  }
  const talking = all.filter((n) => n.status !== "CONDITIONALLY_ACCEPTED" && !n.buyer_paused && !n.seller_paused).length;
  const c = chooseOffer(offers, talking, Date.now(), serverEnv.compareWindowMs);
  if (c.action === "none") return;
  if (c.action === "wait") return void (await emit("mission.compare", { mission_id: missionId }, { delayMs: Math.min(c.ms + 250, 10_000) }));
  const best = offers.find((o) => o.id === c.id)!;
  const why = offers.length > 1 ? `Chosen from ${offers.length} acceptable offers on total cost, condition, seller record, delivery and returns.` : "The only acceptable offer in time.";
  await seal(best.n, best.l, "buyer", best.n.last_seller_cents!, `Confirmed at ${usd(best.n.last_seller_cents!)}. Let's go ahead.`, `${why} All-in about ${usd(best.total)}.`, m.user_id);
}

async function finish(n: Negotiation, status: "REJECTED" | "WITHDRAWN" | "CANCELED" | "EXPIRED", message: string, side: Side | "system", rationale?: string) {
  const upd = await db().from("negotiations").update({ status, status_reason: message.slice(0, 300), turn: null }).eq("id", n.id).in("status", OPEN_NEGOTIATION).select("id");
  if (!upd.data?.length) return;
  await db().from("offers").update({ status: status === "EXPIRED" ? "expired" : "rejected" }).eq("negotiation_id", n.id).eq("status", "pending");
  await post(n, side, side === "system" ? "system" : status === "REJECTED" ? "rejection" : "withdrawal", message);
  const { data: l } = await db().from("listings").select("title").eq("id", n.listing_id).single();
  await logActivity({ userId: n.buyer_user_id, agentId: n.buyer_agent_id, type: `negotiation.${status.toLowerCase()}`, title: `No deal on ${l?.title ?? "item"}`, detail: message, tone: "neutral", refs: { negotiation_id: n.id }, reasoning: side === "buyer" ? rationale : undefined });
  await logActivity({ userId: n.seller_user_id, agentId: n.seller_agent_id, type: `negotiation.${status.toLowerCase()}`, title: `Buyer agent negotiation ended`, detail: message, tone: "neutral", refs: { negotiation_id: n.id }, reasoning: side === "seller" ? rationale : undefined });
  if (n.match_id) await db().from("matches").update({ status: "stale" }).eq("id", n.match_id);
  if (status === "REJECTED") await tellHowClose(n);
  await resumeBuyerMission(n.buyer_mission_id);
}

/** What the seller's last price would cost this buyer all-in, next to what they allowed. Uses only prices already said out loud. */
export async function shortfall(n: Pick<Negotiation, "buyer_user_id" | "buyer_mission_id" | "last_seller_cents" | "delivery_method" | "shipping_payer">, l: Listing) {
  if (!n.last_seller_cents || !n.buyer_mission_id) return null;
  const [{ data: me }, { data: m }] = await Promise.all([db().from("profiles").select("region").eq("id", n.buyer_user_id).single(), db().from("missions").select("budget_cents").eq("id", n.buyer_mission_id).single()]);
  if (!m?.budget_cents) return null;
  const ship = n.delivery_method === "ship" ? splitShipping(await dealShipping(l, n.buyer_user_id), n.shipping_payer ?? l.shipping_payer).buyer : 0;
  const totalCents = Math.ceil((n.last_seller_cents * (1 + taxBpsFor(me?.region) / 10000) + ship) / 100) * 100;
  return { totalCents, budgetCents: m.budget_cents as number, overCents: totalCents - m.budget_cents };
}

/** Two agents can't close a gap their owners could. When it was small, each owner hears where it stopped. */
async function tellHowClose(n: Negotiation) {
  if (!n.last_buyer_cents || !n.last_seller_cents || n.last_seller_cents - n.last_buyer_cents > n.last_seller_cents * 0.2) return;
  const l = (await db().from("listings").select("*").eq("id", n.listing_id).single()).data as Listing | null;
  if (!l || l.status !== "active") return;
  const gap = await shortfall(n, l);
  if (gap && gap.overCents > 0) await notify({ userId: n.buyer_user_id, priority: "action", title: `So close on ${l.title}`, body: `The seller stopped at ${usd(n.last_seller_cents)}, about ${usd(gap.totalCents)} all-in. That's ${usd(gap.overCents)} over your limit. Raise it and your agent will try again.`, link: `/missions/${n.buyer_mission_id}`, groupKey: `close:${n.listing_id}` });
  await notify({ userId: n.seller_user_id, priority: "action", title: `So close on ${l.title}`, body: `A buyer stopped at ${usd(n.last_buyer_cents)}, and your agent at ${usd(n.last_seller_cents)}. If you'd take less, lower your minimum and your agent will try again.`, link: `/marketplace/${l.id}`, groupKey: `close:${n.listing_id}` });
}

/** Opens fresh talks for a buying mission with everything that still fits, best first. For when its owner says to try again. */
export async function retryTalks(missionId: string, userId: string) {
  const { data: m } = await db().from("missions").select("id, user_id, kind, max_parallel").eq("id", missionId).single();
  if (m?.user_id !== userId || m.kind !== "buy") throw Object.assign(new Error("That isn't one of your buying missions."), { status: 403 });
  const { data: live } = await db().from("negotiations").select("id").eq("buyer_mission_id", missionId).in("status", OPEN_NEGOTIATION);
  if (live?.length) return { live: live[0].id as string, started: [], why: null };
  const { data: intent } = await db().from("buying_intents").select("id").eq("mission_id", missionId).eq("status", "active").maybeSingle();
  const { data: ms } = intent ? await db().from("matches").select("id, listing_id, listings!inner(status, flagged)").eq("intent_id", intent.id).eq("listings.status", "active").eq("listings.flagged", false).order("score", { ascending: false }).limit(m.max_parallel) : { data: [] };
  const started: string[] = []; let why: string | null = intent ? (ms?.length ? null : "none_fit") : "not_started";
  for (const x of ms ?? []) {
    const r = await initiateNegotiation({ intentId: intent!.id, listingId: x.listing_id!, matchId: x.id, source: "send_agent" });
    if (r.ok) started.push(r.negotiationId); else why ??= r.code;
  }
  return { live: null, started, why };
}

/** After a negotiation ends without a deal the buyer mission keeps searching. */
export async function resumeBuyerMission(missionId: string | null) {
  if (!missionId) return;
  const { count } = await db().from("negotiations").select("id", { count: "exact", head: true }).eq("buyer_mission_id", missionId).in("status", OPEN_NEGOTIATION);
  if ((count ?? 0) === 0) {
    await setMissionStatus(missionId, "SEARCHING", ["NEGOTIATING", "EXECUTING", "AWAITING_APPROVAL", "ACTIVE"]);
    await emit("mission.resume", { mission_id: missionId }, { delayMs: 1500, dedupeKey: `resume:${missionId}:${Math.floor(Date.now() / 10000)}` });
  }
}

export async function expireNegotiation(n: Negotiation) {
  await finish(n, "EXPIRED", "This negotiation expired.", "system");
}

/** Owner controls from the UI or chat. */
export async function setPaused(negotiationId: string, userId: string, paused: boolean) {
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "neg") as Negotiation;
  const side: Side | null = n.buyer_user_id === userId ? "buyer" : n.seller_user_id === userId ? "seller" : null;
  if (!side) throw Object.assign(new Error("You are not part of this negotiation"), { status: 403 });
  await db().from("negotiations").update(side === "buyer" ? { buyer_paused: paused } : { seller_paused: paused }).eq("id", n.id);
  if (!paused && side === "buyer" && n.status === "CONDITIONALLY_ACCEPTED" && n.buyer_mission_id) await emit("mission.compare", { mission_id: n.buyer_mission_id }, { delayMs: 500 });
  if (!paused && n.turn === side) await emit("negotiation.turn", { negotiation_id: n.id, side, round: n.round }, { delayMs: 500 });
  return side;
}

export async function addInstructions(negotiationId: string, userId: string, text: string) {
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "neg") as Negotiation;
  const side: Side | null = n.buyer_user_id === userId ? "buyer" : n.seller_user_id === userId ? "seller" : null;
  if (!side) throw Object.assign(new Error("You are not part of this negotiation"), { status: 403 });
  const clean = text.slice(0, 600);
  await db().from("negotiations").update(side === "buyer" ? { buyer_instructions: clean } : { seller_instructions: clean }).eq("id", n.id);
  await logActivity({ userId, type: "instructions.updated", title: "New negotiation instructions", detail: clean, refs: { negotiation_id: n.id } });
  return side;
}

export async function withdraw(negotiationId: string, userId: string) {
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "neg") as Negotiation;
  const side: Side | null = n.buyer_user_id === userId ? "buyer" : n.seller_user_id === userId ? "seller" : null;
  if (!side) throw Object.assign(new Error("You are not part of this negotiation"), { status: 403 });
  await finish(n, "WITHDRAWN", side === "buyer" ? "My principal has decided not to proceed." : "My seller has decided not to proceed.", side);
}

/** Seller answered consolidated buyer questions → persist as verified listing facts and resume. */
export async function answerQuestions(negotiationId: string, userId: string, answers: Record<string, string>) {
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "neg") as Negotiation;
  if (n.seller_user_id !== userId) throw Object.assign(new Error("You are not part of this negotiation"), { status: 403 });
  const l = must(await db().from("listings").select("specs, faq").eq("id", n.listing_id).single(), "listing");
  const specs = { ...(l.specs ?? {}) };
  const faq = [...(l.faq ?? [])];
  for (const q of n.pending_questions) {
    const a = answers[q.key]?.trim();
    if (!a) continue;
    specs[q.key] = /^\d+(\.\d+)?$/.test(a) ? Number(a) : a.slice(0, 200);
    faq.push({ q: q.question, a: a.slice(0, 300) });
  }
  const { data: item } = await db().from("listings").update({ specs, faq }).eq("id", n.listing_id).select("item_id").single();
  // Remembered with the item, so a relisting never asks again.
  if (item) await db().from("inventory_items").update({ specs }).eq("id", item.item_id);
  await db().from("approvals").update({ status: "approved", decided_at: new Date().toISOString(), response: answers }).eq("negotiation_id", n.id).eq("kind", "info_request").eq("status", "pending");
  const { data: waiting } = await db().from("negotiations").select("id, round, pending_questions").eq("listing_id", n.listing_id).eq("turn", "seller").in("status", OPEN_NEGOTIATION);
  for (const w of waiting ?? []) {
    if (w.id !== n.id && !(w.pending_questions as unknown[]).length) continue;
    await emit("negotiation.turn", { negotiation_id: w.id, side: "seller", round: w.round }, { delayMs: 400 });
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Manual takeover
// ──────────────────────────────────────────────────────────────────────────

async function mySide(negotiationId: string, userId: string) {
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "neg") as Negotiation;
  const side: Side | null = n.buyer_user_id === userId ? "buyer" : n.seller_user_id === userId ? "seller" : null;
  if (!side) throw Object.assign(new Error("You are not part of this negotiation"), { status: 403 });
  return { n, side };
}

export async function setManual(negotiationId: string, userId: string, on: boolean) {
  const { n, side } = await mySide(negotiationId, userId);
  if (!OPEN_NEGOTIATION.includes(n.status as never)) throw Object.assign(new Error("This negotiation has ended."), { status: 409 });
  await db().from("negotiations").update(side === "buyer" ? { buyer_manual: on } : { seller_manual: on }).eq("id", n.id);
  await logActivity({ userId, type: on ? "negotiation.takeover" : "negotiation.handback", title: on ? "You took over a negotiation" : "Your agent is negotiating again", refs: { negotiation_id: n.id } });
  if (!on && n.turn === side) await emit("negotiation.turn", { negotiation_id: n.id, side, round: n.round }, { delayMs: 400 });
}


/** A move made by the person. Their own saved limits still apply: to go past them, they change the limit first. */
/** The owner picks the price. The agent still does the talking, so people never write to each other. */
export async function manualMove(negotiationId: string, userId: string, m: { move: "offer" | "accept" | "reject"; priceCents?: number }) {
  const { n, side } = await mySide(negotiationId, userId);
  const stop = (message: string, status = 400) => { throw Object.assign(new Error(message), { status }); };
  if (!(side === "buyer" ? n.buyer_manual : n.seller_manual)) stop("Take over this negotiation first.", 409);
  if (!["INITIATED", "ACTIVE", "OFFER_PENDING"].includes(n.status) || n.turn !== side) stop("It isn't your turn yet.", 409);
  const l = must(await db().from("listings").select("*").eq("id", n.listing_id).single(), "listing") as Listing;
  if (l.status !== "active") stop("The item is no longer available.", 409);
  const intent = n.intent_id ? ((await db().from("buying_intents").select("*").eq("id", n.intent_id).single()).data as Intent) : null;
  const ctx = side === "buyer" ? await buyerContext(n, l, intent) : await sellerContext(n, l);
  const theirs = side === "buyer" ? n.last_seller_cents : n.last_buyer_cents;
  const outside = (p: number) => (side === "buyer" ? p > ctx.limits.limitCents : p < ctx.limits.limitCents);
  const blocked = side === "buyer" ? "With shipping and tax, that's over this mission's budget. Raise the budget first if you mean it." : "That would leave you with less than your minimum payout. Lower the minimum first if you mean it.";
  let move: Move;
  if (m.move === "accept") {
    if (theirs === null) stop("There's no offer to accept yet.");
    if (outside(theirs!)) stop(blocked);
    move = { action: "accept", priceCents: theirs!, tactic: "manual" };
  } else if (m.move === "reject") move = { action: "reject", tactic: "manual" };
  else {
    if (!m.priceCents) stop("Enter a price.");
    if (outside(m.priceCents!)) stop(blocked);
    move = theirs !== null && (side === "buyer" ? m.priceCents! >= theirs : m.priceCents! <= theirs) ? { action: "accept", priceCents: theirs, tactic: "manual" } : { action: "offer", priceCents: m.priceCents!, tactic: "manual" };
  }
  if (move.action === "offer" && n.round + 1 >= n.max_rounds) await db().from("negotiations").update({ max_rounds: n.max_rounds + 2 }).eq("id", n.id);
  await applyMove(n, l, side, move, templateMessage(side, move, l, ctx, n), "You made this move yourself.", userId, side === "buyer" ? n.buyer_agent_id : n.seller_agent_id, { limitCents: ctx.limits.limitCents, human: true });
}
