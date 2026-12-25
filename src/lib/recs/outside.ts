import "server-only";
import { db } from "@/lib/supabase/admin";
import { CATALOG } from "@/lib/catalog";
import { log } from "@/lib/log";
import { lookElsewhere } from "@/lib/domain/external";
import { searchableMarkets, type OutsideOffer } from "@/lib/marketplaces/search";
import { LIVE_MISSION } from "@/lib/domain/states";
import { wantsFrom } from "./wants";

export interface OutsidePick { offer: OutsideOffer; key: string; reason: string; want: string; maxCents: number | null }
export interface OutsidePicks { picks: OutsidePick[]; checked: string[]; missing: string[] }

/**
 * The second half of the recommender. For each thing this person wants, look for a real listing on Amidly, and
 * where there is none, ask the other marketplaces. `missing` names the wants nothing here covers.
 */
export async function outsideFor(userId: string, limit = 8): Promise<OutsidePicks> {
  if (!searchableMarkets().length) return { picks: [], checked: [], missing: [] };
  const [{ data: missions }, { data: signals }, { data: wishlist }, { data: prefs }, { data: perms }] = await Promise.all([
    db().from("buying_intents").select("title, product_key, min_condition, missions!inner(budget_cents, status)").eq("user_id", userId).eq("status", "active").eq("is_public_demand", true).in("missions.status", LIVE_MISSION).order("created_at", { ascending: false }).limit(4),
    db().from("user_signals").select("query, product_key").eq("user_id", userId).eq("kind", "search").not("query", "is", null).gte("created_at", new Date(Date.now() - 30 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(4),
    db().from("wishlist_items").select("title, product_key").eq("user_id", userId).eq("status", "watching").order("created_at", { ascending: false }).limit(3),
    db().from("agent_preferences").select("kind, value").eq("user_id", userId),
    db().from("agent_permissions").select("max_per_transaction_cents").eq("user_id", userId).maybeSingle(),
  ]);
  const pref = (k: string) => (prefs ?? []).filter((p) => p.kind === k).map((p) => p.value as string);
  const wants = wantsFrom({
    missions: (missions ?? []).map((m) => ({ title: m.title, productKey: m.product_key, budgetCents: (m.missions as unknown as { budget_cents: number | null }).budget_cents })),
    searches: (signals ?? []).map((s) => ({ query: s.query!, productKey: s.product_key })), wishlist: (wishlist ?? []).map((w) => ({ title: w.title, productKey: w.product_key })),
    liked: pref("liked_product"), interests: pref("interest"), categories: pref("category"), brands: pref("brand"),
    catalog: CATALOG.map((p) => ({ key: p.key, title: p.title, category: p.category, brand: p.brand })), maxCents: perms?.max_per_transaction_cents || null,
  }, 5);
  const found = await Promise.all(wants.map(async (w) => {
    try { return { w, r: await lookElsewhere(userId, w) }; } catch (e) { log.warn("outside picks failed", { error: (e as Error).message }); return { w, r: null }; }
  }));
  const picks: OutsidePick[] = [], seen = new Set<string>(), open = found.filter((f) => f.r && !f.r.here && f.r.sources.length);
  // One from each want in turn, so the first want doesn't take every place, and never more than four of the same thing.
  for (let i = 0; picks.length < limit && i < 4; i++) for (const { w, r } of open) {
    const o = r!.offers[i];
    if (!o || seen.has(`${o.source}:${o.externalId}`) || picks.length >= limit) continue;
    seen.add(`${o.source}:${o.externalId}`); picks.push({ offer: o, key: r!.key, reason: w.why, want: w.text, maxCents: w.maxCents });
  }
  return { picks, checked: [...new Set(open.flatMap((f) => f.r!.sources))], missing: open.map((f) => f.w.text) };
}
