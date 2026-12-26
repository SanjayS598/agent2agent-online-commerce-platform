import "server-only";
import { type Place, pointOf } from "@/lib/places";
import { type Box, BOX_KEY, boxText, parcelFor, tooBig } from "@/lib/shipping/parcel";
import { db, must } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, CATEGORY_BY_SLUG, guessCategory, identifyProduct, type Condition } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { emit } from "./events";
import { logActivity, notify } from "./activity";
import { estimateValue } from "./pricing";
import { assertMissionCapacity, feeFor, PLAN_LIMITS, planFor, requirePro } from "./plans";
import { type Fee, minPriceForNet, sellerNet } from "./fees";
import { nextReduction } from "./pricing-model";
import { typicalSellerShipping } from "./selling";
import { assessListingRisk, screenListing } from "./trust";
import type { Agent, Autonomy, Listing, ListingPrivate, Mission } from "./types";

const fail = (message: string, status = 400, code?: string) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

export async function agentFor(userId: string): Promise<Agent> {
  return must(await db().from("agents").select("*").eq("user_id", userId).eq("kind", "platform").single(), "agent") as Agent;
}

export interface BuySpec {
  title: string;
  query: string;
  productKey?: string | null;
  category?: string | null;
  brand?: string | null;
  requiredSpecs?: Record<string, string | number>;
  preferredSpecs?: Record<string, string | number>;
  maxTotalCents: number;
  targetCents?: number | null;
  minCondition?: Condition;
  delivery?: "ship" | "pickup" | "either";
  radiusMiles?: number | null;
  /** Where they'd pick it up, when that isn't home. */
  near?: Place | null;
  expiresAt?: string | null;
  autonomy?: Autonomy | null;
  strategy?: "quick" | "balanced" | "patient" | "aggressive" | "deadline" | "fixed";
  brands?: string[];
  minSellerReputation?: number;
  alternatives?: string[];
  returnsRequired?: boolean;
  shareIndicativeBudget?: boolean;
  /** The owner re-entered their password to give this mission more autonomy than the agent has by default. */
  autonomyConsent?: boolean;
  instruction?: string;
  parentMissionId?: string | null;
  maxParallel?: number;
}

export async function createBuyMission(userId: string, s: BuySpec) {
  if (!s.parentMissionId) await assertMissionCapacity(userId);
  const agent = await agentFor(userId);
  const profile = must(await db().from("profiles").select("lat, lng, city, region, postal_code").eq("id", userId).single(), "profile");
  const spot = s.near ?? profile, at = pointOf(spot);
  const fprefs = (await db().from("fulfillment_preferences").select("*").eq("user_id", userId).maybeSingle()).data;
  const product = s.productKey ? CATALOG_BY_KEY[s.productKey] : undefined;
  // The AI and agents people connect name categories their own way. An unknown one is dropped, not a reason to fail.
  const category = s.category && CATEGORY_BY_SLUG[s.category] ? s.category : product?.category ?? guessCategory(s.title) ?? null;
  const alternatives = (s.alternatives ?? []).map((a) => a.trim()).filter(Boolean).slice(0, 6);
  const alternativeKeys = alternatives.map((a) => identifyProduct(a)?.product.key).filter((k): k is string => !!k && k !== s.productKey);
  const { data: perms } = await db().from("agent_permissions").select("min_seller_reputation").eq("user_id", userId).single();
  const minReputation = Math.max(s.minSellerReputation ?? 0, Number(perms?.min_seller_reputation ?? 0));
  const mission = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "buy", title: s.title, instruction: s.instruction ?? null, status: "SEARCHING",
    autonomy_override: s.autonomy ?? null, autonomy_consent_at: s.autonomy && s.autonomyConsent ? new Date().toISOString() : null, strategy: s.strategy ?? "balanced", budget_cents: s.maxTotalCents, target_cents: s.targetCents ?? null,
    params: { product_key: s.productKey ?? null, category, negotiation_style: s.strategy ?? "balanced", delivery: s.delivery ?? fprefs?.local_preference ?? "either", brands: s.brands ?? [], alternatives, min_seller_reputation: minReputation, required_specs: s.requiredSpecs ?? {}, preferred_specs: s.preferredSpecs ?? {}, min_condition: s.minCondition ?? "fair" },
    expires_at: s.expiresAt ?? new Date(Date.now() + 30 * 864e5).toISOString(), parent_mission_id: s.parentMissionId ?? null,
    max_parallel: s.maxParallel ?? 3,
  }).select("*").single(), "mission") as Mission;
  let intent: { id: string };
  try {
    intent = must(await db().from("buying_intents").insert({
      user_id: userId, agent_id: agent.id, mission_id: mission.id, title: s.title, query: s.query, category,
      product_key: s.productKey ?? null, brand: s.brand ?? product?.brand ?? null, required_specs: s.requiredSpecs ?? {}, preferred_specs: s.preferredSpecs ?? {},
      min_condition: s.minCondition ?? "fair", delivery: s.delivery ?? (fprefs?.local_preference === "local" ? "pickup" : fprefs?.local_preference === "shipped" ? "ship" : "either"),
      radius_miles: s.radiusMiles ?? fprefs?.pickup_radius_miles ?? 25, lat: at?.[0] ?? null, lng: at?.[1] ?? null, city: spot.city, region: spot.region,
      expires_at: mission.expires_at, brands: s.brands ?? [], alternatives, alternative_keys: alternativeKeys, min_seller_reputation: minReputation, returns_required: s.returnsRequired ?? false, share_indicative_budget: s.shareIndicativeBudget ?? false,
    }).select("id").single(), "intent");
    must(await db().from("intent_private").insert({ intent_id: intent.id, user_id: userId, max_total_cents: s.maxTotalCents, target_cents: s.targetCents ?? null }), "intent private");
  } catch (e) {
    // Without its search a mission would sit there looking busy and never find anything.
    await db().from("missions").delete().eq("id", mission.id);
    throw e;
  }
  await logActivity({ userId, agentId: agent.id, type: "mission.created", title: `New buying mission: ${s.title}`, detail: `Budget ${usd(s.maxTotalCents)} all-in. Searching listings and publishing demand.`, refs: { mission_id: mission.id } });
  await emit("buying_intent.created", { intent_id: intent.id }, { dedupeKey: `intent:${intent.id}` });
  return { mission, intentId: intent.id as string };
}

export interface ListingDraft {
  title: string;
  description: string;
  category: string;
  brand?: string | null;
  productKey?: string | null;
  specs: Record<string, string | number>;
  condition: Condition;
  conditionNotes?: string | null;
  defects?: string[];
  disclosures?: string[];
  tags?: string[];
  faq?: { q: string; a: string }[];
  priceCents: number;
  /** Least the seller wants to receive after the platform fee and any shipping they cover. */
  minNetCents: number;
  allowAutoReduce?: boolean;
  maxReductionPct?: number;
  allowShippingNegotiation?: boolean;
  comparableRequiresApproval?: boolean;
  publishAfterMission?: string | null;
  serial?: string | null;
  confirmDuplicate?: boolean;
  subcategory?: string | null;
  model?: string | null;
  accessories?: string[];
  acceptsReturns?: boolean;
  handlingDays?: number;
  ships?: boolean;
  localPickup?: boolean;
  shippingPayer?: "buyer" | "seller" | "split";
  strategy?: Listing["strategy"];
  deadlineAt?: string | null;
  autoReduce?: { every_hours: number; step_pct: number } | null;
  autoSell?: boolean;
  media?: { storagePath?: string; url?: string; kind?: "image" | "video" }[];
  itemId?: string | null;
  weightOz?: number | null;
  box?: Box | null;
  publish?: boolean;
  parentMissionId?: string | null;
}

/**
 * Creates a listing from details the seller entered, with their confidential terms and a selling mission. Nothing in
 * the agent layer calls this: only a person's own form submission does, and external agents can save drafts at most.
 */
export async function createListing(userId: string, d: ListingDraft) {
  await assertAllowed(`${d.title} ${d.description}`, d.category);
  const serial = await screenListing(userId, { title: d.title, condition: d.condition, itemId: d.itemId, serial: d.serial, confirmDuplicate: d.confirmDuplicate });
  const agent = await agentFor(userId);
  const profile = must(await db().from("profiles").select("lat, lng, city, region, postal_code").eq("id", userId).single(), "profile");
  const at = pointOf(profile);
  const cat = CATEGORY_BY_SLUG[d.category] ?? CATEGORY_BY_SLUG.other;
  const publish = d.publish !== false;
  const weight = d.weightOz ?? cat.defaultWeightOz, ships = d.ships ?? true, payer = d.shippingPayer ?? "buyer";
  const [feeRate, sellerShip] = await Promise.all([feeFor(userId, { pickup: !ships }), typicalSellerShipping({ ships, shipping_payer: payer, postal_code: profile.postal_code, weight_oz: weight, category: cat.slug, specs: d.box ? { [BOX_KEY]: boxText(d.box) } : null, price_cents: d.priceCents })]);
  if (ships && tooBig(parcelFor({ category: cat.slug, weight_oz: weight, specs: d.box ? { [BOX_KEY]: boxText(d.box) } : null }))) throw fail("That box is too big or heavy for a carrier. Offer local pickup instead.", 400, "too_big");
  const minPrice = minPriceForNet(d.minNetCents, feeRate, sellerShip);
  if (minPrice > d.priceCents) throw fail(`At ${usd(d.priceCents)} you'd receive about ${usd(sellerNet(d.priceCents, feeRate, sellerShip))}, which is under your minimum. Raise the price or lower the minimum.`, 400, "min_above_price");
  const est = await estimateValue(d.productKey, d.condition);
  const about = { brand: d.brand ?? null, model: d.model ?? null, subcategory: d.subcategory ?? null, condition: d.condition, specs: d.specs };
  let itemId = d.itemId ?? null;
  if (itemId) {
    const { data: own } = await db().from("inventory_items").select("user_id, never_sell, archived_at").eq("id", itemId).maybeSingle();
    if (!own || own.user_id !== userId) throw fail("That item isn't in your inventory.", 404);
    if (own.never_sell) throw fail("You marked this item as never sell. Change that in your inventory first.", 409, "never_sell");
    if (own.archived_at) throw fail("This item is no longer in your inventory.", 409);
    await db().from("inventory_items").update({ ...about, defects: d.defects ?? [], ...(publish ? { visibility: "listed" } : {}) }).eq("id", itemId);
  } else {
    itemId = must(await db().from("inventory_items").insert({
      user_id: userId, title: d.title, product_key: d.productKey ?? null, category: cat.slug, ...about, condition_notes: d.conditionNotes ?? null, defects: d.defects ?? [],
      visibility: publish ? "listed" : "private", estimated_value_cents: est.cents, estimate_confidence: est.confidence, estimate_updated_at: new Date().toISOString(), weight_oz: weight,
    }).select("id").single(), "item").id as string;
  }
  if (d.media?.length) {
    const { count } = await db().from("inventory_media").select("id", { count: "exact", head: true }).eq("item_id", itemId);
    await db().from("inventory_media").insert(d.media.map((m, i) => ({ item_id: itemId, user_id: userId, storage_path: m.storagePath ?? null, url: m.url ?? null, kind: m.kind ?? "image", position: (count ?? 0) + i })));
  }
  const mission = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "sell", title: `Sell ${d.title}`, status: publish ? "ACTIVE" : "DRAFT", strategy: d.strategy ?? "balanced",
    min_proceeds_cents: d.minNetCents, target_cents: d.priceCents, params: { item_id: itemId }, expires_at: d.deadlineAt ?? new Date(Date.now() + 60 * 864e5).toISOString(),
    parent_mission_id: d.parentMissionId ?? null,
  }).select("*").single(), "mission") as Mission;
  const inserted = await db().from("listings").insert({
    item_id: itemId, seller_user_id: userId, seller_agent_id: agent.id, mission_id: mission.id, title: d.title, description: d.description,
    category: cat.slug, subcategory: d.subcategory ?? null, brand: d.brand ?? null, model: d.model ?? null, product_key: d.productKey ?? null, tags: d.tags ?? [], specs: d.box ? { ...d.specs, [BOX_KEY]: boxText(d.box) } : d.specs, condition: d.condition,
    accessories: d.accessories ?? [], accepts_returns: d.acceptsReturns ?? true, handling_days: d.handlingDays ?? 2,
    disclosures: d.disclosures ?? d.defects ?? [], faq: d.faq ?? [], price_cents: d.priceCents, ships, local_pickup: d.localPickup ?? true,
    shipping_payer: payer, weight_oz: weight, city: profile.city, region: profile.region, postal_code: profile.postal_code,
    lat: at?.[0] ?? null, lng: at?.[1] ?? null, status: publish ? "active" : "draft", strategy: d.strategy ?? "balanced", deadline_at: d.deadlineAt ?? null,
    auto_reduce: d.allowAutoReduce ? d.autoReduce ?? { every_hours: 168, step_pct: 5 } : null, published_at: publish ? new Date().toISOString() : null,
  }).select("*").single();
  if (inserted.error) {
    await db().from("missions").update({ status: "CANCELED" }).eq("id", mission.id);
    if (inserted.error.code === "23505") throw fail("This item already has a listing.", 409, "already_listed");
    throw new Error(inserted.error.message);
  }
  const listing = inserted.data as Listing;
  must(await db().from("listing_private").insert({
    listing_id: listing.id, seller_user_id: userId, min_price_cents: minPrice, min_net_cents: d.minNetCents, auto_sell: d.autoSell ?? false, allow_auto_reduce: !!d.allowAutoReduce,
    max_reduction_pct: d.allowAutoReduce ? d.maxReductionPct ?? 20 : 0, original_price_cents: d.priceCents, allow_shipping_negotiation: !!d.allowShippingNegotiation,
    comparable_requires_approval: !!d.comparableRequiresApproval, publish_after_mission: d.publishAfterMission ?? null, serial_hash: serial,
  }), "listing private");
  await logActivity({ userId, agentId: agent.id, type: "listing.created", title: `${publish ? "Listed" : "Saved a draft of"} ${d.title} at ${usd(d.priceCents)}`,
    detail: d.autoSell ? `Your agent can accept any offer that leaves you ${usd(d.minNetCents)} or more.` : "Your agent will ask before accepting a sale.", tone: "positive", refs: { listing_id: listing.id, mission_id: mission.id } });
  await assessListingRisk(listing, est.cents);
  if (publish) await emit("listing.created", { listing_id: listing.id }, { dedupeKey: `listing:${listing.id}:created` });
  return { listing, mission, itemId };
}

export async function publishListing(listingId: string, userId: string) {
  const { data: l } = await db().from("listings").select("title, description, category, item_id, mission_id, flagged").eq("id", listingId).eq("seller_user_id", userId).maybeSingle();
  if (!l || l.flagged) return false;
  await assertAllowed(`${l.title} ${l.description}`, l.category);
  const upd = await db().from("listings").update({ status: "active", published_at: new Date().toISOString() }).eq("id", listingId).eq("status", "draft").select("id");
  if (!upd.data?.length) return false;
  await db().from("inventory_items").update({ visibility: "listed" }).eq("id", l.item_id);
  if (l.mission_id) await db().from("missions").update({ status: "ACTIVE" }).eq("id", l.mission_id).eq("status", "DRAFT");
  await db().from("listing_private").update({ publish_after_mission: null }).eq("listing_id", listingId);
  await emit("listing.created", { listing_id: listingId }, { dedupeKey: `listing:${listingId}:created` });
  return true;
}

/** Prohibited-product enforcement (category flags + admin-managed terms). */
export async function assertAllowed(text: string, category: string) {
  const { data: cat } = await db().from("categories").select("is_prohibited").eq("slug", category).maybeSingle();
  if (cat?.is_prohibited) throw Object.assign(new Error("This category can't be sold on Amidly."), { status: 422 });
  const { data: terms } = await db().from("prohibited_terms").select("term, reason");
  const t = text.toLowerCase();
  const hit = (terms ?? []).find((x) => new RegExp(`\\b${x.term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t));
  if (hit) throw Object.assign(new Error(`Listings for "${hit.term}" aren't allowed: ${hit.reason}`), { status: 422 });
}

/** A buying mission's all-in limit. Whoever calls this has already checked that the owner may raise it. */
export async function setMissionBudget(missionId: string, userId: string, maxTotalCents: number) {
  const m = must(await db().from("missions").update({ budget_cents: maxTotalCents }).eq("id", missionId).eq("user_id", userId).select("id, title").single(), "budget");
  const { data: intent } = await db().from("buying_intents").select("id").eq("mission_id", m.id).maybeSingle();
  if (intent) {
    await db().from("intent_private").update({ max_total_cents: maxTotalCents }).eq("intent_id", intent.id);
    const { data: again } = await db().from("matches").update({ status: "new" }).eq("intent_id", intent.id).eq("status", "stale").select("id");
    for (const x of again ?? []) await emit("match.discovered", { match_id: x.id }, { dedupeKey: `match:${x.id}:b${maxTotalCents}:${Math.floor(Date.now() / 60000)}` });
    await emit("buying_intent.created", { intent_id: intent.id });
  }
  await logActivity({ userId, type: "mission.budget", title: `${m.title}: budget is now ${usd(maxTotalCents)}`, refs: { mission_id: m.id } });
}

export async function setMissionState(missionId: string, userId: string, action: "pause" | "resume" | "cancel") {
  const m = must(await db().from("missions").select("*").eq("id", missionId).single(), "mission") as Mission;
  if (m.user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (action === "pause") {
    await db().from("missions").update({ status: "PAUSED", params: { ...m.params, paused_from: m.status } }).eq("id", m.id).in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING", "AWAITING_APPROVAL"]);
    await db().from("negotiations").update({ buyer_paused: true }).eq("buyer_mission_id", m.id).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING"]);
    await db().from("negotiations").update({ seller_paused: true }).eq("seller_mission_id", m.id).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING"]);
    if (m.kind === "sell") await db().from("listings").update({ status: "withdrawn" }).eq("mission_id", m.id).eq("status", "active");
  } else if (action === "resume") {
    await db().from("missions").update({ status: m.kind === "buy" ? "SEARCHING" : "ACTIVE" }).eq("id", m.id).eq("status", "PAUSED");
    await db().from("negotiations").update({ buyer_paused: false }).eq("buyer_mission_id", m.id);
    await db().from("negotiations").update({ seller_paused: false }).eq("seller_mission_id", m.id);
    if (m.kind === "sell") {
      const { data: ls } = await db().from("listings").update({ status: "active" }).eq("mission_id", m.id).eq("status", "withdrawn").eq("flagged", false).select("id");
      for (const l of ls ?? []) await emit("listing.updated", { listing_id: l.id });
    }
    await emit("mission.resume", { mission_id: m.id }, { delayMs: 300 });
  } else {
    await db().from("missions").update({ status: "CANCELED" }).eq("id", m.id).in("status", ["DRAFT", "ACTIVE", "SEARCHING", "NEGOTIATING", "AWAITING_APPROVAL", "PAUSED"]);
    await db().from("buying_intents").update({ status: "canceled" }).eq("mission_id", m.id);
    if (m.kind === "sell") await db().from("listings").update({ status: "withdrawn" }).eq("mission_id", m.id).in("status", ["active", "draft"]);
    const { data: open } = await db().from("negotiations").select("id").or(`buyer_mission_id.eq.${m.id},seller_mission_id.eq.${m.id}`).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]);
    for (const n of open ?? []) await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: "Mission canceled", turn: null }).eq("id", n.id);
    // Canceling a bulk sale ends the group, not the listings: those were made one by one and stay for sale.
    if (m.kind === "liquidate") await db().from("missions").update({ parent_mission_id: null }).eq("parent_mission_id", m.id);
    for (const c of (await db().from("missions").select("id").eq("parent_mission_id", m.id)).data ?? []) await setMissionState(c.id, userId, "cancel");
  }
  await logActivity({ userId, type: `mission.${action}`, title: `${action === "pause" ? "Paused" : action === "resume" ? "Resumed" : "Canceled"}: ${m.title}`, refs: { mission_id: m.id } });
}

/** mission.resume → search again for a buying mission. */
export async function resumeMission(missionId: string) {
  const m = (await db().from("missions").select("*").eq("id", missionId).single()).data as Mission | null;
  if (!m || !["SEARCHING", "ACTIVE"].includes(m.status) || m.kind !== "buy") return;
  const { data: intent } = await db().from("buying_intents").select("id").eq("mission_id", m.id).eq("status", "active").maybeSingle();
  if (!intent) return;
  await emit("mission.compare", { mission_id: m.id }, { dedupeKey: `compare:${m.id}:${Math.floor(Date.now() / 10000)}` });
  // Re-open dormant matches, then search for fresh supply.
  const { data: matches } = await db().from("matches").select("id").eq("intent_id", intent.id).in("status", ["new", "notified"]).order("score", { ascending: false }).limit(m.max_parallel);
  for (const mt of matches ?? []) await emit("match.discovered", { match_id: mt.id }, { dedupeKey: `match:${mt.id}:r${Math.floor(Date.now() / 60000)}` });
  await emit("buying_intent.created", { intent_id: intent.id }, { dedupeKey: `intent:${intent.id}:r${Math.floor(Date.now() / 60000)}` });
}

// ──────────────────────────────────────────────────────────────────────────
// Upgrades: sell what you have, buy its replacement, within a net budget
// ──────────────────────────────────────────────────────────────────────────

export interface UpgradeParams {
  require_replacement_first: boolean; allow_uncertain_proceeds: boolean; max_upfront_cents: number; current_title: string; current_item_id: string | null; current_product_key: string | null;
  buy_mission_id?: string; sell_listing_id?: string | null; estimate_sell_cents: number | null; estimate_buy_cents: number | null; bought_cents?: number; committed_net_cents?: number; sold_net_cents?: number; buy_budget_cents?: number;
}

/**
 * How much the replacement may cost. Money from the sale counts only once a buyer has paid for the old item, unless the
 * owner explicitly accepted relying on an estimate. The upfront cap always applies.
 */
export function upgradeBudget(i: { maxNetCents: number; maxUpfrontCents: number; committedNetCents: number; allowUncertain: boolean; estimateSellCents: number | null; feeRate: Fee }) {
  const expected = i.allowUncertain && i.estimateSellCents ? sellerNet(Math.round(i.estimateSellCents * 0.9), i.feeRate) : 0;
  return Math.min(i.maxUpfrontCents, i.maxNetCents + Math.max(i.committedNetCents, expected));
}

export async function createUpgradeMission(userId: string, u: {
  currentItemId?: string | null; currentTitle: string; currentProductKey?: string | null; targetTitle: string; targetProductKey?: string | null; alternatives?: string[];
  maxNetCents: number; maxUpfrontCents?: number | null; requireReplacementFirst?: boolean; allowUncertainProceeds?: boolean; instruction?: string;
}) {
  await assertMissionCapacity(userId);
  const agent = await agentFor(userId);
  const target = u.targetProductKey ? CATALOG_BY_KEY[u.targetProductKey] : undefined;
  const current = u.currentProductKey ? CATALOG_BY_KEY[u.currentProductKey] : undefined;
  const item = u.currentItemId ? (await db().from("inventory_items").select("id, user_id, condition").eq("id", u.currentItemId).maybeSingle()).data : null;
  if (u.currentItemId && item?.user_id !== userId) throw fail("That item isn't in your inventory.", 404);
  const [sellEst, buyEst, feeRate] = await Promise.all([estimateValue(u.currentProductKey ?? null, (item?.condition as Condition) ?? "good"), estimateValue(u.targetProductKey ?? null, "good"), feeFor(userId)]);
  // Already listed? Then that's the listing this upgrade depends on.
  const live = u.currentItemId ? (await db().from("listings").select("id, mission_id").eq("item_id", u.currentItemId).in("status", ["draft", "active"]).maybeSingle()).data : null;
  const params: UpgradeParams = {
    require_replacement_first: u.requireReplacementFirst ?? true, allow_uncertain_proceeds: u.allowUncertainProceeds ?? false, max_upfront_cents: u.maxUpfrontCents ?? u.maxNetCents + (sellEst.cents ?? 0),
    current_item_id: u.currentItemId ?? null, current_title: u.currentTitle, current_product_key: u.currentProductKey ?? null, estimate_sell_cents: sellEst.cents, estimate_buy_cents: buyEst.cents, sell_listing_id: live?.id ?? null,
  };
  const budget = upgradeBudget({ maxNetCents: u.maxNetCents, maxUpfrontCents: params.max_upfront_cents, committedNetCents: 0, allowUncertain: params.allow_uncertain_proceeds, estimateSellCents: sellEst.cents, feeRate });
  const parent = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "upgrade", title: `Upgrade ${u.currentTitle} to ${u.targetTitle}`, instruction: u.instruction ?? null, status: "ACTIVE", budget_cents: u.maxNetCents, params,
  }).select("*").single(), "upgrade") as Mission;
  const buy = await createBuyMission(userId, {
    title: u.targetTitle, query: u.targetTitle, productKey: u.targetProductKey ?? null, category: target?.category ?? current?.category ?? null, alternatives: u.alternatives,
    maxTotalCents: Math.max(100, budget), minCondition: "good", parentMissionId: parent.id, instruction: `Part of an upgrade. Net cost must stay at or under ${usd(u.maxNetCents)}.`,
  });
  const next = { ...params, buy_mission_id: buy.mission.id, buy_budget_cents: budget };
  await db().from("missions").update({ params: next }).eq("id", parent.id);
  if (live?.mission_id) await db().from("missions").update({ parent_mission_id: parent.id }).eq("id", live.mission_id);
  await logActivity({ userId, agentId: agent.id, type: "mission.created", title: "Upgrade started", detail: `Net cost at most ${usd(u.maxNetCents)}. Your agent can spend up to ${usd(budget)} on the replacement right now.`, refs: { mission_id: parent.id } });
  if (!live) await notify({ userId, priority: "action", title: `Prepare the listing for your ${u.currentTitle}`, body: "You write and approve it. Your agent sells it at the right moment in the upgrade.", link: `/listings/new?mission=${parent.id}${u.currentItemId ? `&item=${u.currentItemId}` : ""}` });
  return { mission: { ...parent, params: next } as Mission, buyMissionId: buy.mission.id, needsListing: !live, estimate: { sellCents: sellEst.cents, buyCents: buyEst.cents, sellConfidence: sellEst.confidence, buyConfidence: buyEst.confidence } };
}

/** Attaches a listing its owner just prepared to the upgrade it belongs to. */
export async function linkUpgradeListing(userId: string, missionId: string, listingId: string) {
  const { data: m } = await db().from("missions").select("*").eq("id", missionId).eq("user_id", userId).eq("kind", "upgrade").maybeSingle();
  if (m) await db().from("missions").update({ params: { ...m.params, sell_listing_id: listingId } }).eq("id", m.id);
}

/** Moves an upgrade along when one of its two halves is paid for or completes. */
export async function evaluateUpgrade(txId: string) {
  const tx = (await db().from("transactions").select("*").eq("id", txId).single()).data;
  if (!tx) return;
  for (const childId of [tx.buyer_mission_id, tx.seller_mission_id]) {
    if (!childId) continue;
    const child = (await db().from("missions").select("id, user_id, parent_mission_id, kind").eq("id", childId).single()).data;
    if (!child?.parent_mission_id) continue;
    const parent = (await db().from("missions").select("*").eq("id", child.parent_mission_id).single()).data as Mission | null;
    if (!parent || parent.kind !== "upgrade" || ["COMPLETED", "CANCELED"].includes(parent.status)) continue;
    const p = { ...(parent.params as unknown as UpgradeParams) };
    const settled = tx.status === "COMPLETED";
    if (child.kind === "buy") {
      const first = p.bought_cents === undefined;
      p.bought_cents = tx.total_cents;
      if (first && p.sell_listing_id) {
        // The owner prepared this draft and asked for it to go live once the replacement was secured.
        const { data: lp } = await db().from("listing_private").select("publish_after_mission").eq("listing_id", p.sell_listing_id).maybeSingle();
        if (lp?.publish_after_mission === parent.id && (await publishListing(p.sell_listing_id, parent.user_id))) await logActivity({ userId: parent.user_id, type: "upgrade.progress", title: `Replacement secured, so your ${p.current_title} is now for sale`, tone: "positive", refs: { mission_id: parent.id } });
      } else if (first) await notify({ userId: parent.user_id, priority: "action", title: `Time to list your ${p.current_title}`, body: "Your replacement is secured. Prepare the listing and your agent will sell it.", link: `/listings/new?mission=${parent.id}${p.current_item_id ? `&item=${p.current_item_id}` : ""}` });
    } else {
      p.committed_net_cents = tx.seller_net_cents;
      if (settled) p.sold_net_cents = tx.seller_net_cents;
      if (p.bought_cents === undefined && p.buy_mission_id) {
        const budget = upgradeBudget({ maxNetCents: parent.budget_cents ?? 0, maxUpfrontCents: p.max_upfront_cents, committedNetCents: tx.seller_net_cents, allowUncertain: p.allow_uncertain_proceeds, estimateSellCents: p.estimate_sell_cents, feeRate: await feeFor(parent.user_id) });
        p.buy_budget_cents = budget;
        const { data: buy } = await db().from("missions").update({ budget_cents: budget }).eq("id", p.buy_mission_id).in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING"]).select("id").maybeSingle();
        const { data: intent } = await db().from("buying_intents").select("id").eq("mission_id", p.buy_mission_id).maybeSingle();
        if (buy && intent) {
          await db().from("intent_private").update({ max_total_cents: budget }).eq("intent_id", intent.id);
          await db().from("matches").update({ status: "new" }).eq("intent_id", intent.id).eq("status", "stale");
          await emit("mission.resume", { mission_id: buy.id });
          await logActivity({ userId: parent.user_id, type: "upgrade.progress", title: `Your ${p.current_title} sold, so your agent can now spend up to ${usd(budget)}`, tone: "positive", refs: { mission_id: parent.id } });
        }
      }
    }
    const complete = settled && p.bought_cents !== undefined && p.sold_net_cents !== undefined;
    await db().from("missions").update({ params: p, ...(complete ? { status: "COMPLETED", completed_at: new Date().toISOString(), result: { net_cost_cents: p.bought_cents! - p.sold_net_cents! } } : {}) }).eq("id", parent.id);
    if (complete) await logActivity({ userId: parent.user_id, type: "upgrade.completed", title: "Upgrade complete", detail: `Net cost ${usd(p.bought_cents! - p.sold_net_cents!)}, against a budget of ${usd(parent.budget_cents)}.`, tone: "positive", refs: { mission_id: parent.id } });
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Upgrade plans: replace something on a schedule, or as soon as it's affordable
// ──────────────────────────────────────────────────────────────────────────

export async function createUpgradePlan(userId: string, p: { itemId?: string | null; currentTitle: string; currentProductKey?: string | null; targetTitle: string; targetProductKey?: string | null; mode: "interval" | "affordable"; everyMonths?: number | null; maxNetCents: number }) {
  await requirePro(userId, "recurringUpgrades", "Recurring upgrades");
  if (p.mode === "interval" && !p.everyMonths) throw fail("Choose how often to upgrade.");
  const next = p.mode === "interval" ? new Date(new Date().setMonth(new Date().getMonth() + p.everyMonths!)).toISOString() : null;
  return must(await db().from("upgrade_plans").insert({ user_id: userId, item_id: p.itemId ?? null, current_title: p.currentTitle, current_product_key: p.currentProductKey ?? null, target_title: p.targetTitle, target_product_key: p.targetProductKey ?? null, mode: p.mode, every_months: p.everyMonths ?? null, max_net_cents: p.maxNetCents, next_at: next }).select("*").single(), "upgrade plan");
}
/** Tells people when a planned upgrade is due or affordable. It never starts one: spending needs their go-ahead. */
export async function runUpgradePlans() {
  const { data } = await db().from("upgrade_plans").select("*").eq("status", "active").limit(300);
  for (const p of data ?? []) {
    if (p.last_notified_at && Date.now() - new Date(p.last_notified_at).getTime() < 7 * 864e5) continue;
    if (!PLAN_LIMITS[await planFor(p.user_id)].recurringUpgrades) continue; // kept, and picks up again if they return to Pro
    const [sell, buy, fee] = await Promise.all([estimateValue(p.current_product_key), estimateValue(p.target_product_key), feeFor(p.user_id)]);
    const net = sell.cents && buy.cents ? Math.round(buy.cents * 1.08) - sellerNet(sell.cents, fee) : null;
    const due = p.mode === "interval" && p.next_at && new Date(p.next_at) <= new Date();
    const affordable = p.mode === "affordable" && net !== null && net <= p.max_net_cents;
    if (net !== p.last_estimate_net_cents) await db().from("upgrade_plans").update({ last_estimate_net_cents: net }).eq("id", p.id);
    if (!due && !affordable) continue;
    await db().from("upgrade_plans").update({ last_notified_at: new Date().toISOString(), ...(due && p.every_months ? { next_at: new Date(new Date(p.next_at!).setMonth(new Date(p.next_at!).getMonth() + p.every_months)).toISOString() } : {}) }).eq("id", p.id);
    await notify({ userId: p.user_id, priority: "important", category: "opportunity", title: due ? `Time to upgrade your ${p.current_title}?` : `Upgrading your ${p.current_title} now fits your budget`, body: net !== null ? `We estimate about ${usd(Math.max(0, net))} net for a ${p.target_title}. The final figure depends on what yours sells for.` : `You planned to move to a ${p.target_title}.`, link: `/missions/new?kind=upgrade&plan=${p.id}` });
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Bulk selling: one goal across listings the owner already made
// ──────────────────────────────────────────────────────────────────────────

export async function createBulkSale(userId: string, b: { listingIds: string[]; deadlineAt: string; minTotalCents?: number | null; allowAutoReduce?: boolean; maxReductionPct?: number; title?: string }) {
  await requirePro(userId, "bulkSelling", "Bulk selling");
  if (new Date(b.deadlineAt).getTime() < Date.now() + 864e5) throw fail("Give your agent at least a day.");
  const ids = [...new Set(b.listingIds)];
  const { data } = await db().from("listings").select("id, title, status, mission_id, price_cents, flagged, listing_private(*)").eq("seller_user_id", userId).in("id", ids).in("status", ["active", "draft"]);
  const listings = (data ?? []).map((l) => ({ ...l, lp: (Array.isArray(l.listing_private) ? l.listing_private[0] : l.listing_private) as ListingPrivate }));
  if (listings.length !== ids.length || !listings.length) throw fail("Choose listings that are active or saved as drafts.");
  const fee = await feeFor(userId);
  const floor = listings.reduce((s, l) => s + (l.lp.min_net_cents ?? sellerNet(l.lp.min_price_cents, fee)), 0);
  if (b.minTotalCents && floor < b.minTotalCents) throw fail(`Your minimums add up to ${usd(floor)}, so your agent couldn't promise ${usd(b.minTotalCents)} in total. Raise a minimum or lower the goal.`, 400, "minimums_too_low");
  const agent = await agentFor(userId);
  const expected = listings.reduce((s, l) => s + sellerNet(l.price_cents, fee), 0);
  const parent = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "liquidate", title: b.title || `Sell ${listings.length} items by ${new Date(b.deadlineAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}`, status: "ACTIVE",
    expires_at: b.deadlineAt, strategy: "deadline", min_proceeds_cents: b.minTotalCents ?? null, params: { listing_ids: ids, item_count: listings.length, expected_cents: expected, floor_cents: floor },
  }).select("*").single(), "bulk") as Mission;
  const hours = Math.max(12, Math.round((new Date(b.deadlineAt).getTime() - Date.now()) / 3600e3 / 6));
  for (const l of listings) {
    await db().from("listings").update({ strategy: "deadline", deadline_at: b.deadlineAt, ...(b.allowAutoReduce ? { auto_reduce: { every_hours: hours, step_pct: 5, last_at: new Date().toISOString() } } : {}) }).eq("id", l.id);
    if (b.allowAutoReduce) await db().from("listing_private").update({ allow_auto_reduce: true, max_reduction_pct: b.maxReductionPct ?? 25 }).eq("listing_id", l.id);
    if (l.mission_id) await db().from("missions").update({ parent_mission_id: parent.id, expires_at: b.deadlineAt }).eq("id", l.mission_id);
    if (l.status === "draft") await publishListing(l.id, userId);
  }
  await logActivity({ userId, agentId: agent.id, type: "mission.created", title: `Selling ${listings.length} items together`, detail: `At least ${usd(floor)} to you if everything sells, about ${usd(expected)} at asking prices.`, tone: "positive", refs: { mission_id: parent.id } });
  return { mission: parent, floorCents: floor, expectedCents: expected };
}

/** Applies each seller's own reduction rule, inside the total cut they allowed and above their minimum. */
export async function runAutoReductions() {
  const { data } = await db().from("listings").select("id, price_cents, auto_reduce, updated_at, seller_user_id, title, listing_private(*)").eq("status", "active").not("auto_reduce", "is", null).limit(300);
  for (const l of data ?? []) {
    const ar = l.auto_reduce as { every_hours: number; step_pct: number; last_at?: string };
    if (Date.now() - new Date(ar.last_at ?? l.updated_at).getTime() < ar.every_hours * 3600e3) continue;
    const lp = (Array.isArray(l.listing_private) ? l.listing_private[0] : l.listing_private) as ListingPrivate | null;
    if (!lp?.allow_auto_reduce) continue;
    const next = nextReduction({ priceCents: l.price_cents, stepPct: ar.step_pct, originalCents: lp.original_price_cents ?? l.price_cents, maxReductionPct: lp.max_reduction_pct, minPriceCents: lp.min_price_cents });
    if (next === null) continue;
    const upd = await db().from("listings").update({ price_cents: next, auto_reduce: { ...ar, last_at: new Date().toISOString() } }).eq("id", l.id).eq("price_cents", l.price_cents).select("id");
    if (!upd.data?.length) continue;
    await logActivity({ userId: l.seller_user_id, type: "listing.price_reduced", title: `Lowered ${l.title} to ${usd(next)}`, detail: "Following the price rule you set.", refs: { listing_id: l.id } });
    await emit("listing.updated", { listing_id: l.id });
  }
}
