/**
 * Deterministic negotiation core. Pure functions — no I/O — so the rules that
 * protect each party's money are unit-testable and model-independent. An LLM
 * may *suggest* a different move, but every suggestion is passed through
 * `enforceGuards`, which holds the confidential limits.
 */
import { roundStep } from "@/lib/money";

export type Side = "buyer" | "seller";
export type Strategy = "quick" | "balanced" | "patient" | "max_price" | "deadline" | "aggressive" | "fixed";

export interface PrivateLimits {
  /** buyer: highest item price allowed; seller: lowest price allowed. Never disclosed. */
  limitCents: number;
  /** where this side would like to land */
  targetCents: number;
}

export interface PublicState {
  askCents: number;
  marketCents: number | null;
  round: number; // 0-based number of offers already exchanged
  maxRounds: number;
  myLast: number | null;
  theirLast: number | null;
  /** best competing offer this side holds in parallel negotiations (price, same units) */
  competingBest?: number | null;
}

export type Move =
  | { action: "offer"; priceCents: number; tactic: string }
  | { action: "accept"; priceCents: number; tactic: string }
  | { action: "reject"; tactic: string }
  | { action: "withdraw"; tactic: string };

const EXPONENT: Record<Strategy, number> = { quick: 0.6, balanced: 1.25, deadline: 0.8, patient: 2.0, max_price: 2.2, aggressive: 2.6, fixed: 1 };
/** How far below asking each buying strategy opens. */
const OPENING: Record<Strategy, number> = { quick: 0.95, balanced: 0.88, deadline: 0.9, patient: 0.84, max_price: 0.88, aggressive: 0.76, fixed: 1 };

export function openingPrice(side: Side, lim: PrivateLimits, pub: PublicState, strategy: Strategy): number {
  if (side === "seller") return Math.max(pub.askCents, lim.limitCents);
  const anchor = Math.min(lim.targetCents, pub.marketCents ?? lim.targetCents, pub.askCents);
  // Fixed price: one offer at the target, and no haggling after it.
  if (strategy === "fixed") return Math.min(roundStep(Math.min(lim.targetCents, pub.askCents), "down"), lim.limitCents);
  const open = roundStep(Math.min(anchor * (strategy === "quick" ? 1 : strategy === "aggressive" ? 0.88 : 0.97), pub.askCents * OPENING[strategy]), "down");
  return Math.min(open, lim.limitCents);
}

/** Time-dependent concession: how far toward the limit we are willing to be at this round. */
export function plannedPrice(side: Side, lim: PrivateLimits, pub: PublicState, strategy: Strategy): number {
  const open = openingPrice(side, lim, pub, strategy);
  if (strategy === "fixed") return open;
  const myRound = Math.floor(pub.round / 2);
  const totalMine = Math.max(1, Math.floor(pub.maxRounds / 2) - 1);
  const k = Math.min(1, myRound / totalMine);
  const e = EXPONENT[strategy];
  const raw = open + (lim.limitCents - open) * Math.pow(k, e);
  return roundStep(raw, side === "buyer" ? "down" : "up");
}

export function decide(side: Side, lim: PrivateLimits, pub: PublicState, strategy: Strategy): Move {
  const theirs = pub.theirLast;
  const lastChance = pub.round >= pub.maxRounds - 2;
  const better = (a: number, b: number) => (side === "buyer" ? a <= b : a >= b);
  const withinLimit = (x: number) => better(x, lim.limitCents);

  // A fixed-price side states its price once, takes anything at least that good, and otherwise ends the talk politely.
  if (strategy === "fixed") {
    const price = openingPrice(side, lim, pub, strategy);
    if (theirs !== null && better(theirs, price) && withinLimit(theirs)) return { action: "accept", priceCents: theirs, tactic: "fixed_price" };
    if (pub.myLast === null) return { action: "offer", priceCents: price, tactic: "fixed_price" };
    return pub.round >= 4 ? { action: "reject", tactic: "fixed_price" } : { action: "offer", priceCents: pub.myLast, tactic: "fixed_price" };
  }

  // First move.
  if (pub.myLast === null && theirs === null) {
    return { action: "offer", priceCents: openingPrice(side, lim, pub, strategy), tactic: "anchor" };
  }

  let plan = plannedPrice(side, lim, pub, strategy);
  // Never move backwards relative to our own last offer.
  if (pub.myLast !== null) plan = side === "buyer" ? Math.max(plan, pub.myLast) : Math.min(plan, pub.myLast);

  if (theirs !== null) {
    // A competing offer that is strictly better means we should hold firm rather than accept.
    const competing = pub.competingBest ?? null;
    const beatenByCompetitor = competing !== null && better(competing, theirs) && competing !== theirs;

    if (withinLimit(theirs) && !beatenByCompetitor) {
      // Their offer already meets or beats what we'd propose next → take it.
      if (better(theirs, plan)) return { action: "accept", priceCents: theirs, tactic: "meets_plan" };
      const gap = Math.abs(theirs - plan);
      const smallGap = gap <= Math.max(1000, Math.round(lim.targetCents * 0.015));
      if (smallGap || lastChance) return { action: "accept", priceCents: theirs, tactic: lastChance ? "deadline_close" : "small_gap" };
      // Converge: once the gap is moderate, propose splitting the difference.
      const mid = roundStep((theirs + (pub.myLast ?? plan)) / 2, side === "buyer" ? "down" : "up");
      if (Math.abs(theirs - (pub.myLast ?? plan)) <= Math.round(lim.targetCents * 0.12) && withinLimit(mid) && better(mid, theirs)) {
        const next = side === "buyer" ? Math.max(plan, mid) : Math.min(plan, mid);
        if (!better(theirs, next)) return { action: "offer", priceCents: next, tactic: "split_difference" };
      }
    }
    if (!withinLimit(theirs) && lastChance) {
      // Final offer at our limit; walk if they were already beyond it at the final round.
      if (pub.round >= pub.maxRounds - 1) return { action: "reject", tactic: "outside_authorized_range" };
      return { action: "offer", priceCents: lim.limitCents, tactic: "final_offer" };
    }
  }
  if (pub.myLast !== null && plan === pub.myLast && pub.round >= pub.maxRounds - 1) {
    return { action: "reject", tactic: "no_further_movement" };
  }
  return { action: "offer", priceCents: plan, tactic: "concede" };
}

/**
 * Hard guardrails applied to *any* proposed move, including LLM suggestions:
 * - never cross the confidential limit
 * - never regress against our own previous offer
 * - accepting is only allowed at the counterparty's actual last offer
 */
/** True when a price is one this side's owner has not allowed. Anything that isn't a sensible number counts as not allowed. */
export const crossesLimit = (side: Side, priceCents: number, limitCents: number) => !Number.isSafeInteger(priceCents) || !Number.isFinite(limitCents) || priceCents <= 0 || (side === "buyer" ? priceCents > limitCents : priceCents < limitCents);

export function enforceGuards(side: Side, lim: PrivateLimits, pub: PublicState, move: Move): Move {
  if (move.action === "accept") {
    // Accepting an offer that was never made: open instead, under the same checks.
    if (pub.theirLast === null) return enforceGuards(side, lim, pub, { action: "offer", priceCents: 0, tactic: "guard_reopen" });
    const ok = side === "buyer" ? pub.theirLast <= lim.limitCents : pub.theirLast >= lim.limitCents;
    return ok ? { ...move, priceCents: pub.theirLast } : { action: "offer", priceCents: lim.limitCents, tactic: "guard_clamped" };
  }
  if (move.action !== "offer") return move;
  let price = Math.round(move.priceCents);
  if (!Number.isFinite(price) || price <= 0) {
    // Not a usable price. The rules' own price stands in, or the target when that rounds down to nothing.
    const own = decide(side, lim, pub, "balanced");
    if (own.action === "reject") return own;
    price = "priceCents" in own && own.priceCents > 0 ? Math.round(own.priceCents) : lim.targetCents;
  }
  // Nobody pays, or asks for, more than the listing says.
  price = Math.min(price, pub.askCents);
  if (side === "buyer") {
    price = Math.min(price, lim.limitCents);
    if (pub.myLast !== null) price = Math.max(price, pub.myLast);
    if (pub.theirLast !== null && price >= pub.theirLast) return { action: "accept", priceCents: pub.theirLast, tactic: "guard_accept" };
  } else {
    price = Math.max(price, lim.limitCents);
    if (pub.myLast !== null) price = Math.min(price, pub.myLast);
    if (pub.theirLast !== null && price <= pub.theirLast) return { action: "accept", priceCents: pub.theirLast, tactic: "guard_accept" };
  }
  return { ...move, priceCents: price };
}

/** Text must not reveal the confidential limit unless it equals the price actually offered. */
export function leaksLimit(text: string, limitCents: number, offeredCents?: number) {
  if (offeredCents !== undefined && Math.round(offeredCents) === Math.round(limitCents)) return false;
  const d = Math.round(limitCents / 100);
  const pattern = new RegExp(`\\$?\\b${d.toLocaleString("en-US").replace(",", ",?")}(\\.00)?\\b`);
  return pattern.test(text) || /\b(max(imum)? budget|reservation price|walk[- ]away|my limit is|minimum (i|we) (can|will) accept)\b/i.test(text);
}

/** Utility of an offer for a buyer: lower all-in cost first, then condition, seller record, distance and returns. */
export function buyerUtility(o: { totalCents: number; conditionRank: number; reputation: number; distanceMiles?: number | null; budgetCents: number; deliveryDays?: number | null; acceptsReturns?: boolean }) {
  const price = 1 - Math.min(1.5, o.totalCents / Math.max(1, o.budgetCents));
  const cond = (o.conditionRank - 1) / 4;
  const rep = Math.max(0, Math.min(1, (o.reputation - 3) / 2));
  const speed = o.deliveryDays == null ? 0.5 : Math.max(0, 1 - o.deliveryDays / 10);
  const dist = o.distanceMiles == null ? 0.5 : Math.max(0, 1 - o.distanceMiles / 50);
  return price * 0.6 + cond * 0.17 + rep * 0.11 + speed * 0.04 + dist * 0.04 + (o.acceptsReturns ? 0.04 : 0);
}

export interface HeldOffer { id: string; utility: number; heldAt: number }
/**
 * Parallel negotiations: with at least one acceptable offer in hand, decide whether to keep waiting for the
 * others or take the best one now. Waiting risks losing the item, so it is bounded by `windowMs`.
 */
export function chooseOffer(held: HeldOffer[], stillTalking: number, now: number, windowMs: number): { action: "none" } | { action: "wait"; ms: number } | { action: "take"; id: string } {
  if (!held.length) return { action: "none" };
  const left = Math.min(...held.map((h) => h.heldAt)) + windowMs - now;
  if (stillTalking > 0 && left > 0) return { action: "wait", ms: left };
  return { action: "take", id: held.reduce((a, b) => (b.utility > a.utility ? b : a)).id };
}

/**
 * A seller who allows it may offer to share shipping instead of dropping the price further.
 * Only when the concession still clears their minimum net payout.
 */
export function shippingConcession(i: { allowed: boolean; payer: "buyer" | "seller" | "split"; delivery: "ship" | "pickup" | null; tactic: string; floorWithSplitCents: number; priceCents: number }): "split" | null {
  if (!i.allowed || i.delivery !== "ship" || i.payer !== "buyer") return null;
  if (!["final_offer", "split_difference", "round_limit"].includes(i.tactic)) return null;
  return i.priceCents >= i.floorWithSplitCents ? "split" : null;
}
