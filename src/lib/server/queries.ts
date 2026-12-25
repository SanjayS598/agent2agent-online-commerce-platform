import "server-only";
import { db } from "@/lib/supabase/admin";
import { catalogImage } from "@/lib/catalog";
import { milesApart, type Located } from "@/lib/places";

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
type Placed = Row & Located & { ships: boolean };
async function toCards(rows: Row[], miles?: Map<string, number | null>): Promise<(ListingCard & { seller_user_id: string })[]> {
  const imgs = await imagesFor(rows.map((r) => r.item_id));
  return rows.map((r) => {
    // Coordinates and ZIP stay on the server. A card says the town and a distance.
    const { item_id, agents, lat: _lat, lng: _lng, postal_code: _zip, ...rest } = r;
    return { ...(rest as unknown as ListingCard & { seller_user_id: string }), image: imgs.get(item_id) ?? catalogImage(r.product_key), miles: miles?.get(r.id) ?? null, seller_agent: (agents as ListingCard["seller_agent"]) ?? null };
  });
}

/** How many of the best matches are measured when there's a distance limit. */
const MEASURED = 200;
/** With `maxMiles`, keeps what's that close plus anything that ships. Distances come from `pointOf`, not the raw columns. */
export async function searchListings(p: { q?: string | null; category?: string | null; lat?: number | null; lng?: number | null; maxMiles?: number | null; minCents?: number | null; maxCents?: number | null; conditions?: string[] | null; limit?: number; offset?: number }) {
  const limit = p.limit ?? 40, offset = p.offset ?? 0, from: Located | null = p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null, near = p.maxMiles && from ? p.maxMiles : null;
  const [{ data, error }, close] = await Promise.all([
    db().rpc("search_listings", {
      p_query: p.q ?? null, p_category: p.category ?? null, p_limit: near ? MEASURED : limit, p_offset: near ? 0 : offset, p_lat: null, p_lng: null,
      p_max_miles: null, p_min_cents: p.minCents ?? null, p_max_cents: p.maxCents ?? null, p_condition: p.conditions?.length ? p.conditions : null,
    }),
    near && !p.q ? around(p, near) : [],
  ]);
  if (error) throw error;
  // Browsing by place: what's nearby comes first, even when the newest listings are all somewhere else.
  const ids = [...new Set([...close, ...((data ?? []) as { id: string }[]).map((h) => h.id)])];
  if (!ids.length) return [];
  const { data: rows } = await db().from("listings").select(`${CARD_COLS}, lat, lng, postal_code`).in("id", ids.slice(0, Math.max(MEASURED, limit)));
  const byId = new Map((rows ?? []).map((r) => [r.id, r as unknown as Placed]));
  const miles = new Map([...byId].map(([id, r]) => [id, from ? milesApart(from, r) : null]));
  let ordered = ids.map((id) => byId.get(id)).filter(Boolean) as Placed[];
  if (near) ordered = ordered.filter((r) => r.ships || (miles.get(r.id) ?? Infinity) <= near).slice(offset, offset + limit);
  return toCards(ordered, miles);
}
async function around(p: { lat?: number | null; lng?: number | null; category?: string | null; minCents?: number | null; maxCents?: number | null; conditions?: string[] | null }, miles: number) {
  const dLat = miles / 69, dLng = miles / (69 * Math.max(0.2, Math.cos((p.lat! * Math.PI) / 180)));
  let q = db().from("listings").select("id").eq("status", "active").eq("flagged", false).gte("lat", p.lat! - dLat).lte("lat", p.lat! + dLat).gte("lng", p.lng! - dLng).lte("lng", p.lng! + dLng);
  if (p.category) q = q.eq("category", p.category);
  if (p.minCents != null) q = q.gte("price_cents", p.minCents);
  if (p.maxCents != null) q = q.lte("price_cents", p.maxCents);
  if (p.conditions?.length) q = q.in("condition", p.conditions);
  const { data, error } = await q.order("published_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []).map((l) => l.id as string);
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
