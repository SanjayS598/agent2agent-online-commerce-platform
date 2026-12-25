import "server-only";
import { db } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, identifyProduct, type Condition } from "@/lib/catalog";
import { feeFor } from "./plans";
import { recommendPrice, repriceAdvice, type Recommendation } from "./pricing-model";
import { typicalSellerShipping } from "./selling";
import type { ShippingPayer } from "./fees";
import { notify } from "./activity";
import { usd } from "@/lib/money";
import type { Listing, ListingPrivate } from "./types";

export interface RecommendInput {
  productKey?: string | null; title: string; category: string; condition: Condition; specs: Record<string, string | number>; defects: string[];
  ships: boolean; shippingPayer: ShippingPayer; weightOz?: number | null; excludeListingId?: string;
}

/** Gathers the evidence for a price: sales, competing listings, live demand, time to sell, and this seller's costs. */
export async function recommendFor(userId: string, i: RecommendInput): Promise<Recommendation & { productKey: string | null; sellerShippingCents: number }> {
  const key = i.productKey && CATALOG_BY_KEY[i.productKey] ? i.productKey : identifyProduct(i.title)?.product.key ?? null;
  const since = new Date(Date.now() - 180 * 864e5).toISOString();
  const { data: me } = await db().from("profiles").select("postal_code").eq("id", userId).single();
  const words = i.title.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((w) => w.length > 2).slice(0, 4).join(" ");
  const similar = db().from("listings").select("id, price_cents, condition").eq("status", "active").neq("seller_user_id", userId).neq("id", i.excludeListingId ?? "00000000-0000-0000-0000-000000000000").limit(40);
  const [obs, asks, demand, sold, feeRate, ship] = await Promise.all([
    key ? db().from("market_observations").select("price_cents, condition, observed_at, source").eq("product_key", key).neq("source", "listing_snapshot").gte("observed_at", since).order("observed_at", { ascending: false }).limit(60) : { data: [] },
    key ? similar.eq("product_key", key) : words ? similar.eq("category", i.category).textSearch("search_tsv", words, { type: "plain", config: "english" }) : { data: [] },
    key ? db().from("buying_intents").select("user_id").eq("product_key", key).eq("status", "active").neq("user_id", userId).limit(200) : { data: [] },
    key ? db().from("listings").select("published_at, sold_at").eq("product_key", key).not("sold_at", "is", null).not("published_at", "is", null).limit(100) : { data: [] },
    feeFor(userId, { pickup: !i.ships }),
    typicalSellerShipping({ ships: i.ships, shipping_payer: i.shippingPayer, postal_code: me?.postal_code ?? null, weight_oz: i.weightOz ?? null, category: i.category }),
  ]);
  const days = (sold.data ?? []).map((s) => (new Date(s.sold_at!).getTime() - new Date(s.published_at!).getTime()) / 864e5);
  const r = recommendPrice({
    productKey: key, condition: i.condition, specs: i.specs, defects: i.defects.filter(Boolean), feeRate, sellerShippingCents: ship,
    observations: (obs.data ?? []).map((o) => ({ priceCents: o.price_cents, condition: o.condition, observedAt: o.observed_at, platform: o.source === "platform_sale" })),
    competing: (asks.data ?? []).map((a) => ({ priceCents: a.price_cents, condition: a.condition })), buyers: new Set((demand.data ?? []).map((d) => d.user_id)).size,
    daysToSell: days.length ? { avg: days.reduce((a, b) => a + b, 0) / days.length, n: days.length } : null,
  });
  return { ...r, productKey: key, sellerShippingCents: ship };
}

/** Repricing advice for one of the seller's own listings. It never changes a price by itself. */
export async function repriceFor(l: Listing, lp: ListingPrivate | null) {
  if (l.status !== "active" || l.strategy === "fixed") return null;
  const [rec, asks, negs] = await Promise.all([
    recommendFor(l.seller_user_id, { productKey: l.product_key, title: l.title, category: l.category, condition: l.condition, specs: l.specs, defects: l.disclosures, ships: l.ships, shippingPayer: l.shipping_payer, weightOz: l.weight_oz, excludeListingId: l.id }),
    l.product_key ? db().from("listings").select("price_cents").eq("product_key", l.product_key).eq("condition", l.condition).eq("status", "active").neq("seller_user_id", l.seller_user_id).limit(40) : { data: [] },
    db().from("negotiations").select("status, last_buyer_cents").eq("listing_id", l.id).limit(200),
  ]);
  const failed = (negs.data ?? []).filter((n) => ["REJECTED", "EXPIRED", "WITHDRAWN"].includes(n.status) && n.last_buyer_cents);
  const prices = (asks.data ?? []).map((a) => a.price_cents as number);
  return repriceAdvice({
    priceCents: l.price_cents, valueCents: rec.confidence === "low" || rec.confidence === "none" ? null : rec.valueCents, lowestCompetingCents: prices.length ? Math.min(...prices) : null, competing: prices.length,
    daysListed: (Date.now() - new Date(l.published_at ?? l.created_at).getTime()) / 864e5, views: l.view_count, negotiations: negs.data?.length ?? 0, failedNegotiations: failed.length,
    bestFailedOfferCents: failed.length ? Math.max(...failed.map((n) => n.last_buyer_cents!)) : null, deadlineDays: l.deadline_at ? (new Date(l.deadline_at).getTime() - Date.now()) / 864e5 : null, minPriceCents: lp?.min_price_cents ?? l.price_cents,
  });
}

/** Tells sellers, at most once a week per listing, when there's a concrete reason to change a price. */
export async function adviseSellers() {
  const { data } = await db().from("listings").select("*, listing_private(*)").eq("status", "active").eq("is_seeded", false).lt("published_at", new Date(Date.now() - 2 * 864e5).toISOString()).limit(300);
  for (const row of data ?? []) {
    const lp = (Array.isArray(row.listing_private) ? row.listing_private[0] : row.listing_private) as ListingPrivate | null;
    if (row.auto_reduce) continue;
    const groupKey = `reprice:${row.id}`;
    const { data: recent } = await db().from("notifications").select("id").eq("user_id", row.seller_user_id).eq("group_key", groupKey).gte("created_at", new Date(Date.now() - 7 * 864e5).toISOString()).limit(1);
    if (recent?.length) continue;
    const a = await repriceFor(row as Listing, lp);
    if (a) await notify({ userId: row.seller_user_id, priority: "info", category: "opportunity", title: `Consider ${usd(a.priceCents)} for ${row.title}`, body: `${a.reason} It's your call.`, link: `/marketplace/${row.id}`, groupKey });
  }
}
