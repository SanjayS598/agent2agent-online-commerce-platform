import "server-only";
import { db } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, CATEGORY_BY_SLUG } from "@/lib/catalog";
import { estimateMany, type Estimate } from "@/lib/domain/pricing";
import { searchListings, type ListingCard } from "@/lib/server/queries";
import { log } from "@/lib/log";
import { buildProfile, collaborative, diversify, explore, scoreCandidate, type Candidate, type Signal, type SignalKind } from "./score";

export interface Recommendation { listing: ListingCard & { seller_user_id: string }; reason: string; score: number }

const POSITIVE: SignalKind[] = ["view", "click", "save", "like", "negotiate", "purchase"];
const productInfo = (k: string) => { const p = CATALOG_BY_KEY[k]; return p ? { category: p.category, brand: p.brand } : null; };

/** Personalised marketplace feed for one user. Pure scoring lives in ./score. */
export async function recommendFor(userId: string, limit = 12): Promise<Recommendation[]> {
  const since = new Date(Date.now() - 180 * 864e5).toISOString();
  const [{ data: me }, { data: prefs }, { data: sigs }, { data: perms }, { data: ful }] = await Promise.all([
    db().from("profiles").select("lat, lng").eq("id", userId).maybeSingle(),
    db().from("agent_preferences").select("kind, value").eq("user_id", userId),
    db().from("user_signals").select("kind, listing_id, product_key, category, brand, price_cents, query, created_at").eq("user_id", userId).gte("created_at", since).order("created_at", { ascending: false }).limit(600),
    db().from("agent_permissions").select("max_per_transaction_cents").eq("user_id", userId).maybeSingle(),
    db().from("fulfillment_preferences").select("local_preference, pickup_radius_miles").eq("user_id", userId).maybeSingle(),
  ]);
  const profile = buildProfile(prefs ?? [], (sigs ?? []) as Signal[], productInfo);

  // Collaborative filtering: other users who engaged the same products, and what else they engaged.
  const mine = new Set<string>([...profile.product.entries()].filter(([, v]) => v > 0).map(([k]) => k));
  const [shared, cf, { data: ownIntents }] = await Promise.all([
    candidatePool(me?.lat ?? null, me?.lng ?? null),
    neighbours(userId, mine),
    db().from("buying_intents").select("product_key").eq("user_id", userId).eq("status", "active").not("product_key", "is", null),
  ]);
  // Demand from other people only: remove this user's own active intents from the shared counts.
  const want = new Map(shared.want);
  for (const o of ownIntents ?? []) want.set(o.product_key!, Math.max(0, (want.get(o.product_key!) ?? 0) - 1));

  const keep = shared.listings.map((l, i) => [l, shared.estimates[i]] as const).filter(([l]) => l.seller_user_id !== userId && !profile.dismissed.has(l.id));
  const pool = keep.map(([l]) => l);
  const estimates = keep.map(([, e]) => e);

  const candidates: Candidate[] = pool.map((l, i) => ({
    id: l.id, title: l.title, category: l.category, categoryName: CATEGORY_BY_SLUG[l.category]?.name ?? l.category, brand: l.brand, product_key: l.product_key,
    price_cents: l.price_cents, published_at: l.published_at, miles: l.miles, sellerRep: l.seller_agent?.reputation_score ?? null,
    estimateCents: estimates[i].cents, estimateConfidence: estimates[i].confidence, demand: l.product_key ? want.get(l.product_key) ?? 0 : 0,
  }));
  const ctx = { budgetCents: perms?.max_per_transaction_cents ?? null, radiusMiles: ful?.pickup_radius_miles ?? 15, localPref: (ful?.local_preference ?? "either") as "local" | "shipped" | "either", cf };
  const scored = candidates.map((c) => scoreCandidate(c, profile, ctx));
  const ranked = explore(diversify(scored, limit), scored, profile);
  const byId = new Map(pool.map((l) => [l.id, l]));
  return ranked.map((r) => ({ listing: byId.get(r.c.id)!, reason: r.reason, score: Math.round(r.score * 1000) / 1000 }));
}

type Pool = { listings: (ListingCard & { seller_user_id: string })[]; estimates: Estimate[]; want: Map<string, number> };
const POOL_TTL_MS = 30_000;
const pools = new Map<string, { at: number; p: Promise<Pool> }>();

/**
 * Candidate listings with their price estimates and live demand. Identical for everyone in the same
 * area, so it's shared for 30 seconds (concurrent requests share one load). Per-user data is never cached.
 */
function candidatePool(lat: number | null, lng: number | null): Promise<Pool> {
  const key = lat == null || lng == null ? "anywhere" : `${lat.toFixed(1)},${lng.toFixed(1)}`;
  const hit = pools.get(key);
  if (hit && Date.now() - hit.at < POOL_TTL_MS) return hit.p;
  const p = (async () => {
    const [listings, demand] = await Promise.all([
      searchListings({ lat, lng, limit: 200 }),
      db().from("buying_intents").select("product_key").eq("status", "active").not("product_key", "is", null),
    ]);
    const estimates = await estimateMany(listings.map((l) => ({ productKey: l.product_key, condition: l.condition })));
    const want = new Map<string, number>();
    for (const d of demand.data ?? []) want.set(d.product_key!, (want.get(d.product_key!) ?? 0) + 1);
    return { listings, estimates, want };
  })();
  pools.set(key, { at: Date.now(), p });
  p.catch(() => pools.delete(key));
  if (pools.size > 500) pools.delete(pools.keys().next().value!);
  return p;
}

async function neighbours(userId: string, mine: Set<string>) {
  if (!mine.size) return new Map<string, number>();
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const { data: overlap } = await db().from("user_signals").select("user_id").in("product_key", [...mine]).in("kind", POSITIVE).neq("user_id", userId).gte("created_at", since).limit(2000);
  const users = [...new Set((overlap ?? []).map((r) => r.user_id))].slice(0, 200);
  if (!users.length) return new Map<string, number>();
  const { data: rows } = await db().from("user_signals").select("user_id, product_key").in("user_id", users).in("kind", POSITIVE).not("product_key", "is", null).gte("created_at", since).limit(10000);
  const others = new Map<string, Set<string>>();
  for (const r of rows ?? []) { const s = others.get(r.user_id) ?? new Set<string>(); s.add(r.product_key!.toLowerCase()); others.set(r.user_id, s); }
  return collaborative(mine, others);
}

/** Records one implicit-feedback signal. Never throws: recommendations must not break the action that produced them. */
export async function recordSignal(userId: string, kind: SignalKind, ref: { listingId?: string | null; productKey?: string | null; category?: string | null; brand?: string | null; priceCents?: number | null; query?: string | null } = {}) {
  try {
    let { productKey = null, category = null, brand = null, priceCents = null } = ref;
    if (ref.listingId && !productKey && !category) {
      const { data: l } = await db().from("listings").select("product_key, category, brand, price_cents").eq("id", ref.listingId).maybeSingle();
      if (l) ({ product_key: productKey, category, brand, price_cents: priceCents } = l);
    }
    if (kind === "view" && ref.listingId) {
      // At most one view per listing per hour, so refreshing a page doesn't inflate the profile.
      const { count } = await db().from("user_signals").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("listing_id", ref.listingId).eq("kind", "view").gte("created_at", new Date(Date.now() - 3600e3).toISOString());
      if (count) return;
    }
    if (kind === "search" && ref.query) {
      const { count } = await db().from("user_signals").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("kind", "search").eq("query", ref.query.slice(0, 200)).gte("created_at", new Date(Date.now() - 864e5).toISOString());
      if (count) return;
    }
    await db().from("user_signals").insert({ user_id: userId, kind, listing_id: ref.listingId ?? null, product_key: productKey, category, brand, price_cents: priceCents, query: ref.query?.slice(0, 200) ?? null });
  } catch (e) {
    log.warn("recordSignal failed", { err: String(e), kind });
  }
}
