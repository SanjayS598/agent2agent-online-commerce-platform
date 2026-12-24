import "server-only";
import { db } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { usd } from "@/lib/money";
import { CATALOG_BY_KEY } from "@/lib/catalog";
import { LIVE_MISSION } from "./states";
import { PLAN_LIMITS, planFor } from "./plans";
import { notify } from "./activity";

export interface ExternalOffer { source: string; externalId: string; title: string; priceCents: number; shippingCents: number | null; condition: string | null; sellerRating: number | null; url: string }
/** A marketplace reached through its official API. Discovery and referral only: people check out on that site. */
interface Marketplace { id: string; name: string; enabled(): boolean; search(q: { text: string; maxCents: number; conditions: string }): Promise<ExternalOffer[]> }

let token: { value: string; until: number } | null = null;
async function ebayToken() {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const r = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${serverEnv.ebayClientId}:${serverEnv.ebayClientSecret}`).toString("base64")}` },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  if (!r.ok) throw new Error(`eBay sign-in failed (${r.status})`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, until: Date.now() + j.expires_in * 1000 };
  return token.value;
}
interface EbayItem { itemId: string; title: string; price?: { value: string; currency: string }; shippingOptions?: { shippingCost?: { value: string } }[]; condition?: string; seller?: { feedbackPercentage?: string }; itemWebUrl: string; itemAffiliateWebUrl?: string }
const cents = (v?: string) => (v === undefined ? null : Math.round(Number(v) * 100));

const ebay: Marketplace = {
  id: "ebay", name: "eBay", enabled: () => !!(serverEnv.ebayClientId && serverEnv.ebayClientSecret),
  async search({ text, maxCents, conditions }) {
    const url = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
    url.search = new URLSearchParams({ q: text.slice(0, 100), limit: "12", filter: `price:[..${(maxCents / 100).toFixed(2)}],priceCurrency:USD,buyingOptions:{FIXED_PRICE},conditions:{${conditions}}` }).toString();
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${await ebayToken()}`, "x-ebay-c-marketplace-id": "EBAY_US", ...(serverEnv.ebayCampaignId ? { "x-ebay-c-enduserctx": `affiliateCampaignId=${serverEnv.ebayCampaignId}` } : {}) } });
    if (!r.ok) throw new Error(`eBay search failed (${r.status})`);
    const { itemSummaries = [] } = (await r.json()) as { itemSummaries?: EbayItem[] };
    return itemSummaries.filter((i) => i.price?.currency === "USD" && /^https:\/\/([\w-]+\.)*ebay\.com\//.test(i.itemAffiliateWebUrl ?? i.itemWebUrl)).map((i) => ({
      source: "ebay", externalId: i.itemId, title: i.title.slice(0, 200), priceCents: cents(i.price!.value)!, shippingCents: cents(i.shippingOptions?.[0]?.shippingCost?.value), condition: i.condition ?? null,
      sellerRating: i.seller?.feedbackPercentage ? Number(i.seller.feedbackPercentage) : null, url: i.itemAffiliateWebUrl ?? i.itemWebUrl,
    }));
  },
};
const MARKETPLACES = [ebay];
export const connectedMarketplaces = () => MARKETPLACES.filter((m) => m.enabled()).map((m) => ({ id: m.id, name: m.name }));

export async function scanExternal(missionId: string) {
  const live = MARKETPLACES.filter((m) => m.enabled());
  if (!live.length) return;
  const { data: m } = await db().from("missions").select("id, user_id, title, status, budget_cents, params").eq("id", missionId).maybeSingle();
  if (!m || !LIVE_MISSION.includes(m.status as never) || !m.budget_cents) return;
  const { data: intent } = await db().from("buying_intents").select("query, title, product_key, min_condition, is_public_demand").eq("mission_id", m.id).maybeSingle();
  if (!intent?.is_public_demand) return; // aimed at one Amidly listing
  const text = intent.product_key ? CATALOG_BY_KEY[intent.product_key]?.title ?? intent.title : intent.title;
  const { count: before } = await db().from("external_offers").select("id", { count: "exact", head: true }).eq("mission_id", m.id);
  let best: ExternalOffer | null = null;
  for (const market of live) {
    try {
      const found = (await market.search({ text, maxCents: m.budget_cents, conditions: intent.min_condition === "new" ? "NEW" : "NEW|USED" })).filter((o) => o.priceCents + (o.shippingCents ?? 0) <= m.budget_cents!);
      if (found.length) await db().from("external_offers").upsert(found.map((o) => ({ user_id: m.user_id, mission_id: m.id, source: o.source, external_id: o.externalId, title: o.title, price_cents: o.priceCents, shipping_cents: o.shippingCents, condition: o.condition, seller_rating: o.sellerRating, url: o.url, fetched_at: new Date().toISOString() })), { onConflict: "mission_id,source,external_id" });
      for (const o of found) if (!best || o.priceCents + (o.shippingCents ?? 0) < best.priceCents + (best.shippingCents ?? 0)) best = o;
    } catch (e) { log.warn("external search failed", { market: market.id, error: (e as Error).message }); }
  }
  await db().from("external_offers").delete().eq("mission_id", m.id).lt("fetched_at", new Date(Date.now() - 2 * 864e5).toISOString());
  if (best && !before) await notify({ userId: m.user_id, priority: "info", category: "opportunity", title: `Also found elsewhere: ${m.title}`, body: `From ${usd(best.priceCents + (best.shippingCents ?? 0))} on another marketplace. You'd buy it there, not through Amidly.`, link: `/missions/${m.id}`, groupKey: `ext:${m.id}` });
}

/** Queues missions whose turn has come, more often on Pro. */
export async function dueExternalScans() {
  if (!connectedMarketplaces().length) return [];
  const { data } = await db().from("missions").select("id, user_id").eq("kind", "buy").in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING"]).limit(300);
  const out: { id: string; bucket: number }[] = [];
  const minutes = new Map<string, number>();
  for (const m of data ?? []) {
    if (!minutes.has(m.user_id)) minutes.set(m.user_id, PLAN_LIMITS[await planFor(m.user_id)].crossMarketScanMinutes);
    out.push({ id: m.id, bucket: Math.floor(Date.now() / (minutes.get(m.user_id)! * 60e3)) });
  }
  return out;
}
