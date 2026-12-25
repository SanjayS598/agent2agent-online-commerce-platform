import "server-only";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { CATALOG_BY_KEY, type Condition } from "@/lib/catalog";
import { fits, landed, plausibleFrom } from "@/lib/marketplaces/fit";
import { marketsFor, searchableMarkets, searchOutside, SOURCE_NAME, type OutsideResult } from "@/lib/marketplaces/search";
import { searchListings } from "@/lib/server/queries";
import { LIVE_MISSION } from "./states";
import { PLAN_LIMITS, planFor } from "./plans";
import { logActivity, notify } from "./activity";
import { negotiateElsewhere } from "./outside";
import type { Mission } from "./types";

/**
 * Amidly first, then everywhere else. When no real listing here fits what someone wants, their agent asks the
 * other marketplaces by itself. Demo listings don't count: nobody can receive one.
 */
export interface Want { text: string; productKey?: string | null; maxCents?: number | null; minCondition?: Condition; /** They named this budget for this thing, rather than it being a general spending cap. */ budgeted?: boolean }

export async function onAmidly(userId: string, w: Want) {
  const [rows, same] = await Promise.all([
    searchListings({ q: w.text, maxCents: w.maxCents ?? null, limit: 24 }),
    w.productKey ? db().from("listings").select("id").eq("product_key", w.productKey).eq("status", "active").eq("flagged", false).eq("is_seeded", false).neq("seller_user_id", userId).lte("price_cents", w.maxCents ?? 1e9).limit(5) : Promise.resolve({ data: [] as { id: string }[] }),
  ]);
  return [...new Set([...(same.data ?? []).map((l) => l.id as string), ...rows.filter((l) => !l.is_seeded && l.seller_user_id !== userId && fits(w.text, l.title)).map((l) => l.id)])];
}
export async function lookElsewhere(userId: string, w: Want): Promise<(OutsideResult & { here: number }) | null> {
  const here = (await onAmidly(userId, w)).length;
  if (here || !marketsFor(w.text).length) return here ? { key: "", offers: [], sources: [], fetchedAt: "", here } : null;
  return { ...(await searchMarkets(w)), here };
}
/** Asks the other marketplaces, whatever Amidly has. */
export const searchMarkets = (w: Want) => searchOutside({ text: w.text, maxCents: w.maxCents ?? null, minCents: plausibleFrom({ usualCents: w.productKey ? CATALOG_BY_KEY[w.productKey]?.refCents : null, budgetCents: w.budgeted ? w.maxCents : null }), minCondition: w.minCondition ?? "fair" });
export const nameList = (ids: string[]) => { const n = ids.map((s) => SOURCE_NAME[s] ?? s); return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`; };

export async function scanExternal(missionId: string) {
  if (!searchableMarkets().length) return;
  const { data } = await db().from("missions").select("*").eq("id", missionId).maybeSingle();
  const m = data as Mission | null;
  if (!m || !LIVE_MISSION.includes(m.status as never) || !m.budget_cents) return;
  const { data: intent } = await db().from("buying_intents").select("query, title, product_key, min_condition, is_public_demand").eq("mission_id", m.id).maybeSingle();
  if (!intent?.is_public_demand) return; // aimed at one Amidly listing
  const text = intent.product_key ? CATALOG_BY_KEY[intent.product_key]?.title ?? intent.title : intent.title;
  // Offers from a site that doesn't sell this kind of thing were never real matches.
  const right = marketsFor(text).map((x) => x.id);
  await (right.length ? db().from("external_offers").delete().eq("mission_id", m.id).not("source", "in", `(${right.join(",")})`) : db().from("external_offers").delete().eq("mission_id", m.id));
  const r = await lookElsewhere(m.user_id, { text, productKey: intent.product_key, maxCents: m.budget_cents, minCondition: intent.min_condition, budgeted: true });
  if (!r || r.here || !r.sources.length) return;
  const { count: before } = await db().from("external_offers").select("id", { count: "exact", head: true }).eq("mission_id", m.id);
  if (r.offers.length) await db().from("external_offers").upsert(r.offers.slice(0, 12).map((o) => ({ user_id: m.user_id, mission_id: m.id, source: o.source, external_id: o.externalId, title: o.title, price_cents: o.priceCents, shipping_cents: o.shippingCents, condition: o.condition, seller_rating: o.sellerRating, url: o.url, image_url: o.image, takes_offers: o.takesOffers, fetched_at: new Date().toISOString() })), { onConflict: "mission_id,source,external_id" });
  await db().from("external_offers").delete().eq("mission_id", m.id).lt("fetched_at", new Date(Date.now() - 2 * 864e5).toISOString());
  const names = nameList(r.sources), checked = !!m.params.checked_elsewhere;
  // Said once per mission, and again the first time something turns up.
  if (!checked) await db().from("missions").update({ params: { ...m.params, checked_elsewhere: true } }).eq("id", m.id);
  if (!checked || (r.offers.length && !before)) await logActivity({ userId: m.user_id, agentId: m.agent_id, type: "outside.searched", title: `Nothing on Amidly fits yet, so your agent checked ${names}`, detail: r.offers.length ? `${r.offers.length} fit ${m.title}, from ${usd(landed(r.offers[0]))}.` : `Nothing there fits ${m.title} either. Your agent keeps checking.`, refs: { mission_id: m.id } });
  if (!r.offers.length) return;
  const talk = await negotiateElsewhere(m, r.offers);
  if (!talk && !before) await notify({ userId: m.user_id, priority: "info", category: "opportunity", title: `Found on ${nameList([...new Set(r.offers.map((o) => o.source))])}: ${m.title}`, body: `From ${usd(Math.min(...r.offers.map(landed)))}. Nothing on Amidly fits yet.`, link: `/missions/${m.id}`, groupKey: `external:${m.id}` });
}

/** Queues missions whose turn has come, more often on Pro. */
export async function dueExternalScans() {
  if (!searchableMarkets().length) return [];
  const { data } = await db().from("missions").select("id, user_id").eq("kind", "buy").in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING"]).limit(300);
  const out: { id: string; bucket: number }[] = [];
  const minutes = new Map<string, number>();
  for (const m of data ?? []) {
    if (!minutes.has(m.user_id)) minutes.set(m.user_id, PLAN_LIMITS[await planFor(m.user_id)].crossMarketScanMinutes);
    out.push({ id: m.id, bucket: Math.floor(Date.now() / (minutes.get(m.user_id)! * 60e3)) });
  }
  return out;
}
