import "server-only";
import { db } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { sha256 } from "@/lib/security/crypto";
import { conditionRank, type Condition } from "@/lib/catalog";
import { ebayAppToken, ebayHosts } from "./ebay";
import { closeness, fits, isInstrument, isSpare, landed, musicGear, rankOutside, searchText, wanted } from "./fit";

export interface OutsideOffer { source: string; externalId: string; title: string; priceCents: number; shippingCents: number | null; condition: string | null; sellerRating: number | null; takesOffers: boolean; image: string | null; url: string }
export interface OutsideResult { key: string; offers: OutsideOffer[]; sources: string[]; fetchedAt: string }
interface Query { text: string; maxCents: number | null; minCents: number; minCondition: Condition }
/** A marketplace reached through its official API. Never a scraper. */
interface Source { id: string; name: string; enabled(): boolean; /** Whether this site sells this kind of thing at all. */ sells(text: string): boolean; search(q: Query): Promise<OutsideOffer[]> }

const cents = (v?: string | number | null) => (v === undefined || v === null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100));
const on = (host: string, url?: string) => !!url && new RegExp(`^https://([\\w-]+\\.)*${host.replace(/\./g, "\\.")}/`).test(url);

/** Reverb puts the brand in front of titles that already start with it. */
const tidyTitle = (t: string) => t.replace(/^(\S+)\s+(?=\1\b)/i, "").trim().slice(0, 200);
interface EbayItem { itemId: string; title: string; price?: { value: string; currency: string }; shippingOptions?: { shippingCost?: { value: string } }[]; condition?: string; seller?: { feedbackPercentage?: string }; buyingOptions?: string[]; image?: { imageUrl?: string }; itemWebUrl: string; itemAffiliateWebUrl?: string }
const ebay: Source = {
  id: "ebay", name: "eBay", enabled: () => !!(serverEnv.ebayClientId && serverEnv.ebayClientSecret), sells: () => true,
  async search({ text, maxCents, minCents, minCondition }) {
    const url = new URL(`${ebayHosts().api}/buy/browse/v1/item_summary/search`);
    const filter = [maxCents || minCents ? `price:[${minCents ? (minCents / 100).toFixed(2) : ""}..${maxCents ? (maxCents / 100).toFixed(2) : ""}],priceCurrency:USD` : "", "buyingOptions:{FIXED_PRICE}", `conditions:{${minCondition === "new" ? "NEW" : "NEW|USED"}}`].filter(Boolean).join(",");
    url.search = new URLSearchParams({ q: text.slice(0, 100), limit: "30", filter }).toString();
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${await ebayAppToken()}`, "x-ebay-c-marketplace-id": "EBAY_US", ...(serverEnv.ebayCampaignId ? { "x-ebay-c-enduserctx": `affiliateCampaignId=${serverEnv.ebayCampaignId}` } : {}) } });
    if (!r.ok) throw new Error(`eBay search failed (${r.status})`);
    const { itemSummaries = [] } = (await r.json()) as { itemSummaries?: EbayItem[] };
    return itemSummaries.filter((i) => i.price?.currency === "USD" && on("ebay.com", i.itemAffiliateWebUrl ?? i.itemWebUrl)).map((i) => ({
      source: "ebay", externalId: i.itemId, title: tidyTitle(i.title), priceCents: cents(i.price!.value)!, shippingCents: cents(i.shippingOptions?.[0]?.shippingCost?.value), condition: i.condition ?? null,
      sellerRating: i.seller?.feedbackPercentage ? Number(i.seller.feedbackPercentage) : null, takesOffers: !!i.buyingOptions?.includes("BEST_OFFER"), image: on("i.ebayimg.com", i.image?.imageUrl) ? i.image!.imageUrl! : null, url: i.itemAffiliateWebUrl ?? i.itemWebUrl,
    }));
  },
};

interface ReverbItem { id: number; title: string; price?: { amount_cents: number; currency: string }; condition?: { display_name: string; slug: string }; offers_enabled?: boolean; auction?: boolean; categories?: { full_name: string }[]; state?: { slug: string }; shipping?: { rates?: { region_code: string; rate: { amount_cents: number } }[] }; _links: { web?: { href: string }; photo?: { href: string } } }
const REVERB_RANK: Record<string, number> = { "brand-new": 5, mint: 4, "b-stock": 4, excellent: 4, "very-good": 3, good: 3, fair: 2, poor: 1, "non-functioning": 0 };
/** Reverb's listing search is open and needs no key. It covers music gear and audio. */
const reverb: Source = {
  id: "reverb", name: "Reverb", enabled: () => serverEnv.reverbSearch, sells: (text) => musicGear(text) !== "no",
  async search({ text, maxCents, minCents, minCondition }) {
    const url = new URL(`${serverEnv.reverbHost}/api/listings`);
    url.search = new URLSearchParams({ query: text.slice(0, 100), per_page: "50", ...(minCents ? { price_min: (minCents / 100).toFixed(2) } : {}), ...(maxCents ? { price_max: (maxCents / 100).toFixed(2) } : {}) }).toString();
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/hal+json", "content-type": "application/hal+json", "accept-version": "3.0", "x-display-currency": "USD", "x-shipping-region": "US_CON", "user-agent": "marketplace-search/1.0" } });
    if (!r.ok) throw new Error(`Reverb search failed (${r.status})`);
    const { listings = [] } = (await r.json()) as { listings?: ReverbItem[] };
    const sure = musicGear(text) === "yes";
    return listings.filter((i) => (sure || (closeness(text, i.title) === 1 && !!i.categories?.some((c) => isInstrument(c.full_name)))) && i.price?.currency === "USD" && !i.auction && (i.state?.slug ?? "live") === "live" && on("reverb.com", i._links.web?.href) && !(i.categories?.length && i.categories.some((c) => isSpare(c.full_name, text))) && (REVERB_RANK[i.condition?.slug ?? ""] ?? 3) >= Math.max(1, conditionRank(minCondition))).map((i) => ({
      source: "reverb", externalId: String(i.id), title: tidyTitle(i.title), priceCents: i.price!.amount_cents, shippingCents: i.shipping?.rates?.find((x) => x.region_code === "US_CON")?.rate.amount_cents ?? null, condition: i.condition?.display_name ?? null,
      sellerRating: null, takesOffers: !!i.offers_enabled, image: on("rvb-img.reverb.com", i._links.photo?.href) ? i._links.photo!.href : null, url: i._links.web!.href,
    }));
  },
};

const SOURCES = [ebay, reverb];
export const searchableMarkets = () => SOURCES.filter((s) => s.enabled()).map((s) => ({ id: s.id, name: s.name }));
/** The connected marketplaces that could have this. Reverb is never asked for a phone. */
export const marketsFor = (text: string) => SOURCES.filter((s) => s.enabled() && s.sells(text)).map((s) => ({ id: s.id, name: s.name }));
export const SOURCE_NAME: Record<string, string> = Object.fromEntries(SOURCES.map((s) => [s.id, s.name]));

const FRESH_MS = 20 * 60_000;
const running = new Map<string, Promise<OutsideResult>>();
/** Asks every connected marketplace, keeps what really fits, and remembers the answer for twenty minutes. */
export function searchOutside(q: Query): Promise<OutsideResult> {
  const live = SOURCES.filter((s) => s.enabled() && s.sells(q.text)), words = wanted(q.text);
  const key = sha256(JSON.stringify([2, words, q.maxCents, q.minCents, q.minCondition, live.map((s) => s.id)])).slice(0, 40);
  if (!live.length || !words.length) return Promise.resolve({ key, offers: [], sources: [], fetchedAt: new Date().toISOString() });
  const busy = running.get(key);
  if (busy) return busy;
  const p = ask(key, q, live).finally(() => running.delete(key));
  running.set(key, p);
  return p;
}
async function ask(key: string, q: Query, live: Source[]): Promise<OutsideResult> {
  const { data: hit } = await db().from("external_search_cache").select("results, sources, fetched_at").eq("key", key).maybeSingle();
  if (hit && Date.now() - new Date(hit.fetched_at).getTime() < FRESH_MS) return { key, offers: hit.results as OutsideOffer[], sources: hit.sources, fetchedAt: hit.fetched_at };
  const text = searchText(q.text), sources: string[] = [], found: OutsideOffer[] = [];
  await Promise.all(live.map(async (s) => {
    try { found.push(...(await s.search({ ...q, text }))); sources.push(s.id); }
    catch (e) { log.warn("outside search failed", { market: s.id, error: (e as Error).message }); }
  }));
  const seen = new Set<string>(), first = (o: OutsideOffer) => { const k = `${o.source}|${o.title.toLowerCase()}|${o.priceCents}`; return seen.has(k) ? false : !!seen.add(k); };
  const offers = rankOutside(found.filter((o) => o.priceCents >= Math.max(1, q.minCents) && fits(text, o.title) && (!q.maxCents || landed(o) <= q.maxCents) && first(o)), text).slice(0, 24), fetchedAt = new Date().toISOString();
  // A search that every site refused isn't an answer, so it isn't kept.
  if (sources.length) await db().from("external_search_cache").upsert({ key, results: offers, sources, fetched_at: fetchedAt });
  return { key, offers, sources, fetchedAt };
}
/** An offer exactly as the marketplace described it. The browser only ever names it; it never supplies the price. */
export async function cachedOffer(key: string, externalId: string) {
  const { data } = await db().from("external_search_cache").select("results").eq("key", key).maybeSingle();
  return ((data?.results ?? []) as OutsideOffer[]).find((o) => o.externalId === externalId) ?? null;
}
export const forgetOldSearches = () => db().from("external_search_cache").delete().lt("fetched_at", new Date(Date.now() - 864e5).toISOString());
