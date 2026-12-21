import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, CATEGORY_BY_SLUG, type Condition } from "@/lib/catalog";
import { usd, roundStep } from "@/lib/money";
import { emit } from "./events";
import { logActivity } from "./activity";
import { estimateValue } from "./pricing";
import type { Agent, Autonomy, Listing, Mission } from "./types";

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
  expiresAt?: string | null;
  autonomy?: Autonomy | null;
  strategy?: "quick" | "balanced" | "patient";
  instruction?: string;
  parentMissionId?: string | null;
  maxParallel?: number;
}

export async function createBuyMission(userId: string, s: BuySpec) {
  const agent = await agentFor(userId);
  const profile = must(await db().from("profiles").select("lat, lng, city, region").eq("id", userId).single(), "profile");
  const fprefs = (await db().from("fulfillment_preferences").select("*").eq("user_id", userId).maybeSingle()).data;
  const product = s.productKey ? CATALOG_BY_KEY[s.productKey] : undefined;
  const category = s.category ?? product?.category ?? null;
  const mission = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "buy", title: s.title, instruction: s.instruction ?? null, status: "SEARCHING",
    autonomy_override: s.autonomy ?? null, strategy: s.strategy ?? "balanced", budget_cents: s.maxTotalCents, target_cents: s.targetCents ?? null,
    params: { product_key: s.productKey ?? null, category, negotiation_style: s.strategy ?? "balanced", delivery: s.delivery ?? fprefs?.local_preference ?? "either" },
    expires_at: s.expiresAt ?? new Date(Date.now() + 30 * 864e5).toISOString(), parent_mission_id: s.parentMissionId ?? null,
    max_parallel: s.maxParallel ?? 3,
  }).select("*").single(), "mission") as Mission;
  const intent = must(await db().from("buying_intents").insert({
    user_id: userId, agent_id: agent.id, mission_id: mission.id, title: s.title, query: s.query, category,
    product_key: s.productKey ?? null, brand: s.brand ?? product?.brand ?? null, required_specs: s.requiredSpecs ?? {}, preferred_specs: s.preferredSpecs ?? {},
    min_condition: s.minCondition ?? "fair", delivery: s.delivery ?? (fprefs?.local_preference === "local" ? "pickup" : fprefs?.local_preference === "shipped" ? "ship" : "either"),
    radius_miles: s.radiusMiles ?? fprefs?.pickup_radius_miles ?? 25, lat: profile.lat, lng: profile.lng, city: profile.city, region: profile.region,
    expires_at: mission.expires_at,
  }).select("id").single(), "intent");
  must(await db().from("intent_private").insert({ intent_id: intent.id, user_id: userId, max_total_cents: s.maxTotalCents, target_cents: s.targetCents ?? null }), "intent private");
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
  minPriceCents: number;
  ships?: boolean;
  localPickup?: boolean;
  shippingPayer?: "buyer" | "seller" | "split";
  strategy?: Listing["strategy"];
  deadlineAt?: string | null;
  autoReduce?: { every_hours: number; step_pct: number } | null;
  autoSell?: boolean;
  media?: { storagePath?: string; url?: string }[];
  itemId?: string | null;
  weightOz?: number | null;
  publish?: boolean;
  parentMissionId?: string | null;
}

/** Creates (or reuses) the inventory item, a listing with a confidential floor, and a selling mission. */
export async function createListing(userId: string, d: ListingDraft) {
  if (d.minPriceCents > d.priceCents) throw Object.assign(new Error("Minimum price can't exceed the asking price"), { status: 400 });
  await assertAllowed(d.title + " " + d.description, d.category);
  const agent = await agentFor(userId);
  const profile = must(await db().from("profiles").select("lat, lng, city, region, postal_code").eq("id", userId).single(), "profile");
  const cat = CATEGORY_BY_SLUG[d.category] ?? CATEGORY_BY_SLUG.other;
  let itemId = d.itemId ?? null;
  if (!itemId) {
    const est = await estimateValue(d.productKey, d.condition);
    const item = must(await db().from("inventory_items").insert({
      user_id: userId, title: d.title, brand: d.brand ?? null, product_key: d.productKey ?? null, category: cat.slug, specs: d.specs,
      condition: d.condition, condition_notes: d.conditionNotes ?? null, defects: d.defects ?? [], visibility: "listed",
      estimated_value_cents: est.cents, estimate_confidence: est.confidence, estimate_updated_at: new Date().toISOString(), weight_oz: d.weightOz ?? cat.defaultWeightOz,
    }).select("id").single(), "item");
    itemId = item.id as string;
    for (const [i, m] of (d.media ?? []).entries()) {
      await db().from("inventory_media").insert({ item_id: itemId, user_id: userId, storage_path: m.storagePath ?? null, url: m.url ?? null, position: i });
    }
  } else {
    const own = must(await db().from("inventory_items").select("user_id").eq("id", itemId).single(), "item");
    if (own.user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
    await db().from("inventory_items").update({ visibility: "listed", condition: d.condition, specs: d.specs }).eq("id", itemId);
    for (const [i, m] of (d.media ?? []).entries()) await db().from("inventory_media").insert({ item_id: itemId, user_id: userId, storage_path: m.storagePath ?? null, url: m.url ?? null, position: 100 + i });
  }
  const mission = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "sell", title: `Sell ${d.title}`, status: "ACTIVE", strategy: d.strategy ?? "balanced",
    min_proceeds_cents: d.minPriceCents, target_cents: d.priceCents, params: { item_id: itemId }, expires_at: d.deadlineAt ?? new Date(Date.now() + 60 * 864e5).toISOString(),
    parent_mission_id: d.parentMissionId ?? null,
  }).select("*").single(), "mission") as Mission;
  const publish = d.publish !== false;
  const listing = must(await db().from("listings").insert({
    item_id: itemId, seller_user_id: userId, seller_agent_id: agent.id, mission_id: mission.id, title: d.title, description: d.description,
    category: cat.slug, brand: d.brand ?? null, product_key: d.productKey ?? null, tags: d.tags ?? [], specs: d.specs, condition: d.condition,
    disclosures: d.disclosures ?? d.defects ?? [], faq: d.faq ?? [], price_cents: d.priceCents, ships: d.ships ?? true, local_pickup: d.localPickup ?? true,
    shipping_payer: d.shippingPayer ?? "buyer", weight_oz: d.weightOz ?? cat.defaultWeightOz, city: profile.city, region: profile.region, postal_code: profile.postal_code,
    lat: profile.lat, lng: profile.lng, status: publish ? "active" : "draft", strategy: d.strategy ?? "balanced", deadline_at: d.deadlineAt ?? null,
    auto_reduce: d.autoReduce ?? null, published_at: publish ? new Date().toISOString() : null,
  }).select("*").single(), "listing") as Listing;
  must(await db().from("listing_private").insert({ listing_id: listing.id, seller_user_id: userId, min_price_cents: d.minPriceCents, auto_sell: d.autoSell ?? false }), "listing private");
  await logActivity({ userId, agentId: agent.id, type: "listing.created", title: `${publish ? "Listed" : "Drafted"} ${d.title} at ${usd(d.priceCents)}`,
    detail: d.autoSell ? `Your agent can sell at ${usd(d.minPriceCents)} or more without asking.` : "Your agent will ask before accepting a sale.", tone: "positive", refs: { listing_id: listing.id, mission_id: mission.id } });
  if (publish) await emit("listing.created", { listing_id: listing.id }, { dedupeKey: `listing:${listing.id}:created` });
  return { listing, mission, itemId };
}

export async function publishListing(listingId: string, userId: string) {
  const upd = await db().from("listings").update({ status: "active", published_at: new Date().toISOString() }).eq("id", listingId).eq("seller_user_id", userId).eq("status", "draft").select("id");
  if (upd.data?.length) await emit("listing.created", { listing_id: listingId }, { dedupeKey: `listing:${listingId}:created` });
  return !!upd.data?.length;
}

/** Prohibited-product enforcement (category flags + admin-managed terms). */
export async function assertAllowed(text: string, category: string) {
  const { data: cat } = await db().from("categories").select("is_prohibited").eq("slug", category).maybeSingle();
  if (cat?.is_prohibited) throw Object.assign(new Error("This category can't be sold on Concordly."), { status: 422 });
  const { data: terms } = await db().from("prohibited_terms").select("term, reason");
  const t = text.toLowerCase();
  const hit = (terms ?? []).find((x) => new RegExp(`\\b${x.term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t));
  if (hit) throw Object.assign(new Error(`Listings for "${hit.term}" aren't allowed: ${hit.reason}`), { status: 422 });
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
      const { data: ls } = await db().from("listings").update({ status: "active" }).eq("mission_id", m.id).eq("status", "withdrawn").select("id");
      for (const l of ls ?? []) await emit("listing.updated", { listing_id: l.id });
    }
    await emit("mission.resume", { mission_id: m.id }, { delayMs: 300 });
  } else {
    await db().from("missions").update({ status: "CANCELED" }).eq("id", m.id).in("status", ["DRAFT", "ACTIVE", "SEARCHING", "NEGOTIATING", "AWAITING_APPROVAL", "PAUSED"]);
    await db().from("buying_intents").update({ status: "canceled" }).eq("mission_id", m.id);
    if (m.kind === "sell") await db().from("listings").update({ status: "withdrawn" }).eq("mission_id", m.id).in("status", ["active", "draft"]);
    const { data: open } = await db().from("negotiations").select("id").or(`buyer_mission_id.eq.${m.id},seller_mission_id.eq.${m.id}`).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]);
    for (const n of open ?? []) await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: "Mission canceled", turn: null }).eq("id", n.id);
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
  // Re-open dormant matches, then search for fresh supply.
  const { data: matches } = await db().from("matches").select("id").eq("intent_id", intent.id).in("status", ["new", "notified"]).order("score", { ascending: false }).limit(m.max_parallel);
  for (const mt of matches ?? []) await emit("match.discovered", { match_id: mt.id }, { dedupeKey: `match:${mt.id}:r${Math.floor(Date.now() / 60000)}` });
  await emit("buying_intent.created", { intent_id: intent.id }, { dedupeKey: `intent:${intent.id}:r${Math.floor(Date.now() / 60000)}` });
}

/** Upgrade: sell current device + buy replacement, with net-cost constraint and optional "secure replacement first". */
export async function createUpgradeMission(userId: string, u: { currentItemId?: string | null; currentTitle: string; currentProductKey?: string | null; targetTitle: string; targetProductKey?: string | null; maxNetCents: number; requireReplacementFirst?: boolean; instruction?: string }) {
  const agent = await agentFor(userId);
  const target = u.targetProductKey ? CATALOG_BY_KEY[u.targetProductKey] : undefined;
  const current = u.currentProductKey ? CATALOG_BY_KEY[u.currentProductKey] : undefined;
  const sellEst = await estimateValue(u.currentProductKey ?? null, "good");
  const buyEst = await estimateValue(u.targetProductKey ?? null, "like_new");
  const parent = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "upgrade", title: `Upgrade ${u.currentTitle} → ${u.targetTitle}`, instruction: u.instruction ?? null, status: "ACTIVE",
    budget_cents: u.maxNetCents, params: { require_replacement_first: u.requireReplacementFirst ?? true, current_item_id: u.currentItemId ?? null, current_title: u.currentTitle, current_product_key: u.currentProductKey ?? null, estimate_sell_cents: sellEst.cents, estimate_buy_cents: buyEst.cents },
  }).select("*").single(), "upgrade") as Mission;
  // Buy budget = max net + expected proceeds (conservatively at 90% of the sell estimate).
  const expectedProceeds = sellEst.cents ? Math.round(sellEst.cents * 0.9) : 0;
  const buyBudget = u.maxNetCents + expectedProceeds;
  const buy = await createBuyMission(userId, {
    title: u.targetTitle, query: u.targetTitle, productKey: u.targetProductKey ?? null, category: target?.category ?? current?.category ?? null,
    maxTotalCents: buyBudget, minCondition: "good", parentMissionId: parent.id, instruction: `Part of upgrade: net cost ≤ ${usd(u.maxNetCents)}`,
  });
  let sellListingId: string | null = null;
  if (!(u.requireReplacementFirst ?? true)) sellListingId = await listUpgradeTradeIn(userId, parent, u, sellEst.cents);
  await db().from("missions").update({ params: { ...parent.params, buy_mission_id: buy.mission.id, sell_listing_id: sellListingId, buy_budget_cents: buyBudget } }).eq("id", parent.id);
  await logActivity({ userId, agentId: agent.id, type: "mission.created", title: `Upgrade mission started`, detail: `Target net cost ≤ ${usd(u.maxNetCents)}. Estimated trade-in ${usd(sellEst.cents)}, replacement ~${usd(buyEst.cents)}.`, refs: { mission_id: parent.id } });
  return { mission: parent, buyMissionId: buy.mission.id, estimate: { sellCents: sellEst.cents, buyCents: buyEst.cents, sellConfidence: sellEst.confidence, buyConfidence: buyEst.confidence } };
}

async function listUpgradeTradeIn(userId: string, parent: Mission, u: { currentItemId?: string | null; currentTitle: string; currentProductKey?: string | null }, estimate: number | null) {
  const product = u.currentProductKey ? CATALOG_BY_KEY[u.currentProductKey] : undefined;
  const ask = roundStep((estimate ?? 30000) * 1.05, "up");
  const { listing } = await createListing(userId, {
    title: u.currentTitle, description: `Selling my ${u.currentTitle} as part of an upgrade. Fully working; reset and ready.`, category: product?.category ?? "phones",
    productKey: u.currentProductKey ?? null, brand: product?.brand ?? null, specs: product?.specs ?? {}, condition: "good",
    priceCents: ask, minPriceCents: roundStep((estimate ?? 30000) * 0.88, "down"), itemId: u.currentItemId ?? null, autoSell: true, parentMissionId: parent.id, strategy: "balanced",
  });
  return listing.id;
}

/** Called when a transaction completes: advances compound (upgrade) missions. */
export async function evaluateUpgrade(txId: string) {
  const tx = (await db().from("transactions").select("*").eq("id", txId).single()).data;
  if (!tx) return;
  for (const childId of [tx.buyer_mission_id, tx.seller_mission_id]) {
    if (!childId) continue;
    const child = (await db().from("missions").select("parent_mission_id, kind").eq("id", childId).single()).data;
    if (!child?.parent_mission_id) continue;
    const parent = (await db().from("missions").select("*").eq("id", child.parent_mission_id).single()).data as Mission | null;
    if (!parent || parent.kind !== "upgrade" || ["COMPLETED", "CANCELED"].includes(parent.status)) continue;
    const params = parent.params as Record<string, unknown>;
    if (child.kind === "buy" && !params.sell_listing_id) {
      const sellId = await listUpgradeTradeIn(parent.user_id, parent, { currentItemId: params.current_item_id as string | null, currentTitle: String(params.current_title ?? "Trade-in"), currentProductKey: (params.current_product_key as string | null) ?? null }, (params.estimate_sell_cents as number) ?? null);
      await db().from("missions").update({ status: "EXECUTING", params: { ...params, sell_listing_id: sellId, bought_cents: tx.total_cents } }).eq("id", parent.id);
      await logActivity({ userId: parent.user_id, type: "upgrade.progress", title: "Replacement secured — listing your old device", detail: `Bought for ${usd(tx.total_cents)}. Now selling the trade-in.`, tone: "positive", refs: { mission_id: parent.id } });
    } else {
      const done = child.kind === "buy" ? { bought_cents: tx.total_cents } : { sold_net_cents: tx.seller_net_cents };
      const next = { ...params, ...done };
      const complete = next.bought_cents !== undefined && next.sold_net_cents !== undefined;
      await db().from("missions").update({ params: next, ...(complete ? { status: "COMPLETED", completed_at: new Date().toISOString(), result: { net_cost_cents: (next.bought_cents as number) - (next.sold_net_cents as number) } } : {}) }).eq("id", parent.id);
      if (complete) await logActivity({ userId: parent.user_id, type: "upgrade.completed", title: "Upgrade complete", detail: `Net cost ${usd((next.bought_cents as number) - (next.sold_net_cents as number))} (budget ${usd(parent.budget_cents)})`, tone: "positive", refs: { mission_id: parent.id } });
    }
  }
}

/** Liquidation: bulk sell objective with a deadline. Builds a plan, lists items with deadline strategy. */
export async function createLiquidationMission(userId: string, l: { deadlineAt: string; itemIds?: string[]; instruction?: string; goal?: "max" | "fast" }) {
  const agent = await agentFor(userId);
  let q = db().from("inventory_items").select("*").eq("user_id", userId).is("archived_at", null).neq("visibility", "listed").limit(200);
  if (l.itemIds?.length) q = q.in("id", l.itemIds);
  const all = must(await q, "items");
  const parent = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "liquidate", title: `Sell everything before ${new Date(l.deadlineAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
    instruction: l.instruction ?? null, status: "EXECUTING", expires_at: l.deadlineAt, strategy: l.goal === "fast" ? "quick" : "deadline",
    params: { item_count: all.length },
  }).select("*").single(), "liq") as Mission;
  const days = Math.max(1, (new Date(l.deadlineAt).getTime() - Date.now()) / 864e5);
  let listed = 0;
  let expected = 0;
  for (const it of all) {
    const est = await estimateValue(it.product_key, it.condition);
    const base = est.cents ?? it.estimated_value_cents ?? null;
    if (!base) continue; // unknown value → ask the user rather than guessing
    const ask = roundStep(base * (l.goal === "fast" ? 0.98 : 1.08), "up");
    const floor = roundStep(base * (days < 5 ? 0.6 : 0.72), "down");
    expected += base;
    await createListing(userId, {
      title: it.title, description: `${it.title} in ${it.condition.replace("_", " ")} condition. Moving sale — must go by ${new Date(l.deadlineAt).toLocaleDateString()}.`,
      category: it.category, brand: it.brand, productKey: it.product_key, specs: it.specs, condition: it.condition, defects: it.defects,
      priceCents: ask, minPriceCents: floor, itemId: it.id, strategy: "auto_reduce", deadlineAt: l.deadlineAt,
      autoReduce: { every_hours: Math.max(6, Math.round((days * 24) / 6)), step_pct: 5 }, autoSell: true, parentMissionId: parent.id,
      ships: CATEGORY_BY_SLUG[it.category]?.group !== "Home", localPickup: true,
    });
    listed++;
  }
  await db().from("missions").update({ params: { item_count: all.length, listed, expected_cents: expected } }).eq("id", parent.id);
  await logActivity({ userId, agentId: agent.id, type: "mission.created", title: `Liquidation plan: ${listed} of ${all.length} items listed`, detail: `Expected ~${usd(expected)}. Prices step down automatically toward your floor as the deadline approaches.`, tone: "positive", refs: { mission_id: parent.id } });
  return { mission: parent, listed, skipped: all.length - listed };
}

/** Periodic auto price reduction within authorized floors. */
export async function runAutoReductions() {
  const { data } = await db().from("listings").select("id, price_cents, auto_reduce, updated_at, seller_user_id, title, deadline_at").eq("status", "active").not("auto_reduce", "is", null).limit(200);
  for (const l of data ?? []) {
    const ar = l.auto_reduce as { every_hours: number; step_pct: number; last_at?: string };
    const last = new Date(ar.last_at ?? l.updated_at).getTime();
    if (Date.now() - last < ar.every_hours * 3600e3) continue;
    const { data: priv } = await db().from("listing_private").select("min_price_cents").eq("listing_id", l.id).single();
    if (!priv) continue;
    const next = Math.max(priv.min_price_cents, roundStep(l.price_cents * (1 - ar.step_pct / 100), "down"));
    if (next >= l.price_cents) continue;
    await db().from("listings").update({ price_cents: next, auto_reduce: { ...ar, last_at: new Date().toISOString() } }).eq("id", l.id);
    await logActivity({ userId: l.seller_user_id, type: "listing.price_reduced", title: `Lowered ${l.title} to ${usd(next)}`, detail: "Automatic reduction within your floor.", refs: { listing_id: l.id } });
    await emit("listing.updated", { listing_id: l.id });
  }
}
