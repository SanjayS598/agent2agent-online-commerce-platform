import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { conditionRank, type Condition } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { emit } from "./events";
import { logActivity, notify } from "./activity";
import type { Intent, Listing } from "./types";

/**
 * Matching engine:
 *   structured prefilter (SQL) → hard constraints → privacy-preserving
 *   compatibility → utility ranking → notify compatible agents.
 * Hard constraints always filter before ranking.
 */

export interface PairEval { pass: boolean; score: number; reasons: Record<string, unknown>; distance: number | null; unknownSpecs: string[] }

export function miles(aLat: number | null, aLng: number | null, bLat: number | null, bLng: number | null): number | null {
  if (aLat == null || aLng == null || bLat == null || bLng == null) return null;
  const R = 3958.8, toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(bLat - aLat), dLng = toR(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(aLat)) * Math.cos(toR(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const lc = (v: unknown) => String(v ?? "").toLowerCase().trim();

/** Does a listing satisfy a required spec? `unknown` when the listing doesn't state it. */
export function specSatisfied(key: string, want: string | number, have: unknown): "yes" | "no" | "unknown" {
  if (have === undefined || have === null || have === "") return "unknown";
  if (typeof want === "number" || /_(gb|in|tb)$/.test(key)) {
    const w = Number(want), h = Number(String(have).replace(/[^\d.]/g, ""));
    if (Number.isFinite(w) && Number.isFinite(h)) return h >= w ? "yes" : "no";
  }
  return lc(have).includes(lc(want)) || lc(want).includes(lc(have)) ? "yes" : "no";
}

export function evaluatePair(intent: Intent, l: Pick<Listing, "condition" | "specs" | "ships" | "local_pickup" | "lat" | "lng" | "price_cents" | "category" | "product_key" | "title"> & { brand?: string | null; accepts_returns?: boolean }, textRank: number, reputation = 5): PairEval {
  const reasons: Record<string, unknown> = {};
  if (conditionRank(l.condition as Condition) < conditionRank(intent.min_condition)) return { pass: false, score: 0, reasons: { condition: "below minimum" }, distance: null, unknownSpecs: [] };
  const fail = (why: Record<string, string>): PairEval => ({ pass: false, score: 0, reasons: why, distance: null, unknownSpecs: [] });
  if (reputation < Number(intent.min_seller_reputation ?? 0)) return fail({ seller: "rating below minimum" });
  if (intent.brands?.length && !intent.brands.some((b) => lc(l.brand).includes(lc(b)) || lc(l.title).includes(lc(b)))) return fail({ brand: "not an accepted brand" });
  if (intent.returns_required && l.accepts_returns === false) return fail({ returns: "seller doesn't take returns" });
  const unknownSpecs: string[] = [];
  for (const [k, v] of Object.entries(intent.required_specs ?? {})) {
    const s = specSatisfied(k, v, l.specs?.[k]);
    if (s === "no") return { pass: false, score: 0, reasons: { spec: `${k} mismatch` }, distance: null, unknownSpecs: [] };
    if (s === "unknown") unknownSpecs.push(k);
  }
  const distance = miles(intent.lat, intent.lng, l.lat, l.lng);
  const radius = intent.radius_miles ?? 25;
  const pickupOk = l.local_pickup && distance !== null && distance <= radius;
  const shipOk = l.ships;
  if (intent.delivery === "pickup" && !pickupOk) return { pass: false, score: 0, reasons: { delivery: "outside pickup radius" }, distance, unknownSpecs };
  if (intent.delivery === "ship" && !shipOk) return { pass: false, score: 0, reasons: { delivery: "seller does not ship" }, distance, unknownSpecs };
  if (intent.delivery === "either" && !shipOk && !pickupOk) return { pass: false, score: 0, reasons: { delivery: "no compatible delivery" }, distance, unknownSpecs };

  let score = Math.min(1, textRank) * 0.35;
  if (intent.product_key && intent.product_key === l.product_key) { score += 0.35; reasons.identity = "exact product"; }
  else if (l.product_key && intent.alternative_keys?.includes(l.product_key)) { score += 0.2; reasons.identity = "accepted alternative"; }
  score += ((conditionRank(l.condition as Condition) - 1) / 4) * 0.1;
  score += Math.max(0, Math.min(1, (reputation - 3) / 2)) * 0.08;
  for (const [k, v] of Object.entries(intent.preferred_specs ?? {})) if (specSatisfied(k, v, l.specs?.[k]) === "yes") score += 0.04;
  if (pickupOk) { score += 0.06; reasons.pickup = `${Math.round(distance!)} mi away`; }
  if (unknownSpecs.length) { score -= 0.05; reasons.needs_clarification = unknownSpecs; }
  reasons.delivery = pickupOk && shipOk ? "pickup or shipping" : pickupOk ? "pickup" : "shipping";
  return { pass: true, score: Math.max(0.01, Math.min(1, score)), reasons, distance, unknownSpecs };
}

async function restricted(userId: string, category: string) {
  const { data } = await db().from("agent_permissions").select("restricted_categories").eq("user_id", userId).maybeSingle();
  return (data?.restricted_categories ?? []).includes(category);
}

async function recordMatch(intent: Intent, target: { listing?: Listing; item?: { id: string; user_id: string; title: string; category: string } }, ev: PairEval, revive = false) {
  const sellerId = target.listing?.seller_user_id ?? target.item!.user_id;
  const band = target.listing
    ? (must(await db().rpc("compatibility_band", { p_intent: intent.id, p_listing: target.listing.id }), "compat") as string)
    : "possible";
  if (band === "unlikely") return null; // privacy-preserving: never reveals why
  const row = {
    intent_id: intent.id, listing_id: target.listing?.id ?? null, inventory_item_id: target.item?.id ?? null,
    buyer_user_id: intent.user_id, seller_user_id: sellerId, score: Number(ev.score.toFixed(4)), reasons: ev.reasons, compatibility: band,
  };
  const ins = await db().from("matches").insert(row).select("id").maybeSingle();
  if (ins.error) {
    if (ins.error.code === "23505") {
      // Already matched. A price change is a reason to talk again if the last attempt went nowhere.
      if (!revive || !target.listing) return null;
      const { data } = await db().from("matches").update({ status: "new", score: row.score, compatibility: band }).eq("intent_id", intent.id).eq("listing_id", target.listing.id).in("status", ["stale", "notified"]).select("id").maybeSingle();
      return data?.id ?? null;
    }
    throw new Error(ins.error.message);
  }
  return ins.data!.id as string;
}

/** listing.created / listing.updated → find buyer demand. */
export async function matchListing(listingId: string, revive = false) {
  const listing = must(await db().from("listings").select("*").eq("id", listingId).single(), "listing") as Listing;
  if (listing.status !== "active") return 0;
  const cands = must(await db().rpc("intent_candidates_for_listing", { p_listing: listingId }), "cands") as { intent_id: string; text_rank: number }[];
  if (!cands.length) return 0;
  const intents = must(await db().from("buying_intents").select("*").in("id", cands.map((c) => c.intent_id)), "intents") as Intent[];
  const { data: agent } = await db().from("agents").select("reputation_score").eq("id", listing.seller_agent_id).maybeSingle();
  let n = 0;
  for (const intent of intents) {
    if (await restricted(intent.user_id, listing.category)) continue;
    const ev = evaluatePair(intent, listing, cands.find((c) => c.intent_id === intent.id)?.text_rank ?? 0, Number(agent?.reputation_score ?? 5));
    if (!ev.pass) continue;
    const matchId = await recordMatch(intent, { listing }, ev, revive);
    if (!matchId) continue;
    n++;
    await emit("match.discovered", { match_id: matchId }, { dedupeKey: `match:${matchId}${revive ? `:${listing.price_cents}` : ""}` });
  }
  if (n > 0) {
    await logActivity({ userId: listing.seller_user_id, agentId: listing.seller_agent_id, type: "match.discovered",
      title: `${n} buyer agent${n > 1 ? "s" : ""} match your ${listing.title}`, detail: "Matching demand found as soon as the listing went live.", tone: "positive",
      refs: { listing_id: listing.id } });
  }
  return n;
}

/** buying_intent.created → search supply (listings and discoverable inventory). */
export async function matchIntent(intentId: string) {
  const intent = must(await db().from("buying_intents").select("*").eq("id", intentId).single(), "intent") as Intent;
  if (intent.status !== "active") return 0;
  const cands = must(await db().rpc("listing_candidates_for_intent", { p_intent: intentId }), "cands") as { listing_id: string | null; item_id: string | null; text_rank: number }[];
  const listingIds = cands.filter((c) => c.listing_id).map((c) => c.listing_id!);
  const itemIds = cands.filter((c) => c.item_id).map((c) => c.item_id!);
  const listings = listingIds.length ? (must(await db().from("listings").select("*").in("id", listingIds), "listings") as Listing[]) : [];
  const items = itemIds.length ? (must(await db().from("inventory_items").select("*").in("id", itemIds), "items") as (Listing & { user_id: string; attractive_offer_cents: number | null })[]) : [];
  const { data: sellers } = listings.length ? await db().from("agents").select("id, reputation_score").in("id", listings.map((l) => l.seller_agent_id)) : { data: [] };
  const reputation = new Map((sellers ?? []).map((a) => [a.id as string, Number(a.reputation_score)]));
  let n = 0;
  for (const l of listings) {
    if (await restricted(intent.user_id, l.category)) continue;
    const ev = evaluatePair(intent, l, cands.find((c) => c.listing_id === l.id)?.text_rank ?? 0, reputation.get(l.seller_agent_id) ?? 5);
    if (!ev.pass) continue;
    const matchId = await recordMatch(intent, { listing: l }, ev);
    if (!matchId) continue;
    n++;
    await emit("match.discovered", { match_id: matchId }, { dedupeKey: `match:${matchId}` });
  }
  // Passive inventory: discoverable items never reveal owner identity or the buyer's budget.
  for (const it of items) {
    const ev = evaluatePair(intent, { ...it, ships: true, local_pickup: true, lat: null, lng: null, price_cents: 0 } as never, cands.find((c) => c.item_id === it.id)?.text_rank ?? 0);
    if (!ev.pass) continue;
    const matchId = await recordMatch(intent, { item: { id: it.id, user_id: it.user_id, title: it.title, category: it.category } }, ev);
    if (!matchId) continue;
    await emit("inventory.discoverable", { match_id: matchId }, { dedupeKey: `disc:${matchId}` });
  }
  return n;
}

/** An item was opened to offers: check it against buyers who are already looking. */
export async function matchItem(itemId: string) {
  const cands = must(await db().rpc("intent_candidates_for_item", { p_item: itemId }), "item cands") as { intent_id: string; text_rank: number }[];
  if (!cands.length) return 0;
  const { data: it } = await db().from("inventory_items").select("*").eq("id", itemId).single();
  const intents = must(await db().from("buying_intents").select("*").in("id", cands.map((c) => c.intent_id)), "intents") as Intent[];
  let n = 0;
  for (const intent of intents) {
    const ev = evaluatePair(intent, { ...it, ships: true, local_pickup: true, lat: null, lng: null, price_cents: 0 } as never, cands.find((c) => c.intent_id === intent.id)?.text_rank ?? 0);
    if (!ev.pass) continue;
    const matchId = await recordMatch(intent, { item: { id: it.id, user_id: it.user_id, title: it.title, category: it.category } }, ev);
    if (!matchId) continue;
    n++;
    await emit("inventory.discoverable", { match_id: matchId }, { dedupeKey: `disc:${matchId}` });
  }
  return n;
}

/** A deliberately wide band around a budget, so the notice helps without giving the number away. */
export function indicativeBand(cents: number) {
  const step = cents >= 100000 ? 25000 : cents >= 30000 ? 10000 : 5000;
  const low = Math.max(step, Math.floor((cents * 0.8) / step) * step);
  return { low, high: Math.max(low + step, Math.ceil((cents * 1.05) / step) * step) };
}

/**
 * The owner of an item that's open to offers learns that someone wants it. A budget is mentioned only when that buyer
 * chose to share an approximate one, and always as an indication: nothing here commits either side.
 */
export async function notifyPassiveDemand(matchId: string) {
  const m = must(await db().from("matches").select("*, inventory_items(*), buying_intents(title, share_indicative_budget)").eq("id", matchId).single(), "match");
  const item = m.inventory_items;
  if (item.never_sell || item.visibility !== "discoverable") return;
  const { data: priv } = await db().from("intent_private").select("max_total_cents").eq("intent_id", m.intent_id).maybeSingle();
  const attractive = item.attractive_offer_cents && priv && priv.max_total_cents >= item.attractive_offer_cents;
  const band = m.buying_intents?.share_indicative_budget && priv ? indicativeBand(priv.max_total_cents) : null;
  const detail = [band ? `Their approximate budget is ${usd(band.low)} to ${usd(band.high)}. That's an indication, not an offer.` : null, attractive ? "It meets the price you said would tempt you." : null, "List it yourself and your agent can start negotiating."].filter(Boolean).join(" ");
  const title = attractive ? `A buyer may pay ${usd(item.attractive_offer_cents)} or more for your ${item.title}` : `Someone is looking for your ${item.title}`;
  await logActivity({ userId: item.user_id, type: "opportunity.passive", tone: attractive ? "positive" : "neutral", title, detail, refs: { item_id: item.id, match_id: matchId } });
  await notify({ userId: item.user_id, priority: attractive ? "important" : "info", category: "opportunity", title, body: detail, link: `/listings/new?item=${item.id}`, groupKey: `demand:${item.id}` });
}
