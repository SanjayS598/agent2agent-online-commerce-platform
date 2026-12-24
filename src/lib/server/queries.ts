import "server-only";
import { db } from "@/lib/supabase/admin";
import { catalogImage } from "@/lib/catalog";

/** Public card for a listing — never includes the seller's floor, notes or identity beyond agent handle. */
export interface ListingCard {
  id: string; title: string; price_cents: number; condition: string; category: string; brand: string | null; product_key: string | null;
  city: string | null; region: string | null; ships: boolean; local_pickup: boolean; status: string; published_at: string | null;
  image: string | null; miles: number | null; is_seeded: boolean; seller_agent: { handle: string; name: string; reputation_score: number; completed_transactions: number } | null;
}
const CARD_COLS = "id, item_id, title, price_cents, condition, category, brand, product_key, city, region, ships, local_pickup, status, published_at, is_seeded, seller_user_id, agents:seller_agent_id(handle, name, reputation_score, completed_transactions)";

export const mediaUrl = (m: { storage_path: string | null; url: string | null } | undefined | null) =>
  !m ? null : m.url ?? (m.storage_path ? `/api/media/${m.storage_path}` : null);

export async function imagesFor(itemIds: string[]) {
  const map = new Map<string, string>();
  if (!itemIds.length) return map;
  const { data } = await db().from("inventory_media").select("item_id, storage_path, url, position").in("item_id", itemIds).eq("kind", "image").order("position");
  for (const m of data ?? []) if (!map.has(m.item_id)) { const u = mediaUrl(m); if (u) map.set(m.item_id, u); }
  return map;
}

type Row = Record<string, unknown> & { id: string; item_id: string; product_key: string | null; agents: unknown };
async function toCards(rows: Row[], miles?: Map<string, number | null>): Promise<(ListingCard & { seller_user_id: string })[]> {
  const imgs = await imagesFor(rows.map((r) => r.item_id));
  return rows.map((r) => {
    const { item_id, agents, ...rest } = r;
    return { ...(rest as unknown as ListingCard & { seller_user_id: string }), image: imgs.get(item_id) ?? catalogImage(r.product_key), miles: miles?.get(r.id) ?? null, seller_agent: (agents as ListingCard["seller_agent"]) ?? null };
  });
}

export async function searchListings(p: { q?: string | null; category?: string | null; lat?: number | null; lng?: number | null; maxMiles?: number | null; minCents?: number | null; maxCents?: number | null; conditions?: string[] | null; limit?: number; offset?: number }) {
  const { data, error } = await db().rpc("search_listings", {
    p_query: p.q ?? null, p_category: p.category ?? null, p_limit: p.limit ?? 40, p_offset: p.offset ?? 0, p_lat: p.lat ?? null, p_lng: p.lng ?? null,
    p_max_miles: p.maxMiles ?? null, p_min_cents: p.minCents ?? null, p_max_cents: p.maxCents ?? null, p_condition: p.conditions?.length ? p.conditions : null,
  });
  if (error) throw error;
  const hits = (data ?? []) as { id: string; rank: number; miles: number | null }[];
  if (!hits.length) return [];
  const { data: rows } = await db().from("listings").select(CARD_COLS).in("id", hits.map((h) => h.id));
  const byId = new Map((rows ?? []).map((r) => [r.id, r as unknown as Row]));
  const ordered = hits.map((h) => byId.get(h.id)).filter(Boolean) as Row[];
  return toCards(ordered, new Map(hits.map((h) => [h.id, h.miles])));
}

export async function listingCardsByIds(ids: string[]) {
  if (!ids.length) return [];
  const { data } = await db().from("listings").select(CARD_COLS).in("id", ids);
  return toCards((data ?? []) as unknown as Row[]);
}

export async function demandSummary(category?: string | null) {
  const { data } = await db().rpc("demand_summary", { p_category: category ?? null });
  return (data ?? []) as { category: string | null; product_key: string; label: string; agents: number; newest: string; regions: string[]; pickup_ok: number; ship_ok: number }[];
}

export interface DemandRow { product_key: string; label: string; category: string | null; buyers: number; low_cents: number | null; high_cents: number | null; sellers: number; sold_30d: number; avg_days_to_sell: number | null; new_buyers_7d: number }
/** Aggregated demand. The database returns budget ranges only when five or more buyers stand behind them. */
export async function demandIntel(p: { category?: string | null; keys?: string[] } = {}) {
  const { data } = await db().rpc("demand_intel", { p_keys: p.keys ?? null, p_category: p.category ?? null });
  return ((data ?? []) as DemandRow[]).map((d) => ({ ...d, avg_days_to_sell: d.avg_days_to_sell === null ? null : Number(d.avg_days_to_sell) }));
}
