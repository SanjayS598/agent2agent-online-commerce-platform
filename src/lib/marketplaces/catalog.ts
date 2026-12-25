/** The other marketplaces Amidly works with. Safe for the browser: no keys, no calls. */
export const MARKETPLACE_IDS = ["ebay", "facebook", "offerup", "craigslist", "mercari", "poshmark", "depop", "nextdoor"] as const;
export type MarketplaceId = (typeof MARKETPLACE_IDS)[number];

export interface MarketplaceInfo {
  id: MarketplaceId; name: string;
  /** How sales usually happen there. */
  goodFor: string;
  /** Where a person starts a new listing. */
  sellUrl: string;
  /** Domains a pasted listing link may live on. */
  hosts: string[];
  titleMax: number;
  /** Null where a search needs a city first. */
  search: ((q: string, maxDollars: number | null) => string) | null;
}

const url = (base: string, params: Record<string, string | null>) => { const u = new URL(base); for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v); return u.toString(); };
const max = (n: number | null) => (n ? String(Math.floor(n)) : null);

export const MARKETPLACES: MarketplaceInfo[] = [
  { id: "ebay", name: "eBay", goodFor: "Shipping nationwide", sellUrl: "https://www.ebay.com/sl/sell", hosts: ["ebay.com", "ebay.us"], titleMax: 80, search: (q, m) => url("https://www.ebay.com/sch/i.html", { _nkw: q, _udhi: max(m) }) },
  { id: "facebook", name: "Facebook Marketplace", goodFor: "Local pickup", sellUrl: "https://www.facebook.com/marketplace/create/item", hosts: ["facebook.com", "fb.com", "fb.me"], titleMax: 100, search: (q, m) => url("https://www.facebook.com/marketplace/search/", { query: q, maxPrice: max(m) }) },
  { id: "offerup", name: "OfferUp", goodFor: "Local pickup", sellUrl: "https://offerup.com/", hosts: ["offerup.com", "offerup.co"], titleMax: 100, search: (q) => url("https://offerup.com/search", { q }) },
  { id: "craigslist", name: "Craigslist", goodFor: "Local pickup, furniture and bikes", sellUrl: "https://post.craigslist.org/", hosts: ["craigslist.org"], titleMax: 70, search: null },
  { id: "mercari", name: "Mercari", goodFor: "Shipping smaller items", sellUrl: "https://www.mercari.com/sell/", hosts: ["mercari.com", "merc.li"], titleMax: 80, search: (q) => url("https://www.mercari.com/search/", { keyword: q }) },
  { id: "poshmark", name: "Poshmark", goodFor: "Clothing and home", sellUrl: "https://poshmark.com/create-listing", hosts: ["poshmark.com", "posh.mk"], titleMax: 80, search: (q) => url("https://poshmark.com/search", { query: q }) },
  { id: "depop", name: "Depop", goodFor: "Vintage and streetwear", sellUrl: "https://www.depop.com/products/create/", hosts: ["depop.com", "depop.app.link"], titleMax: 100, search: (q) => url("https://www.depop.com/search/", { q }) },
  { id: "nextdoor", name: "Nextdoor", goodFor: "Selling to neighbors", sellUrl: "https://nextdoor.com/for_sale_and_free/", hosts: ["nextdoor.com"], titleMax: 100, search: null },
];
export const MARKETPLACE = Object.fromEntries(MARKETPLACES.map((m) => [m.id, m])) as Record<MarketplaceId, MarketplaceInfo>;

/** Accepts a pasted link only if it's https and really on that marketplace. Returns the cleaned link, or null. */
export function postingUrl(id: MarketplaceId, raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (!MARKETPLACE[id].hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  u.hash = "";
  return u.toString();
}

/** Trims to a site's title limit at a word boundary. The person sees the result and can change it. */
export function fitTitle(title: string, limit: number) {
  if (title.length <= limit) return title;
  const cut = title.slice(0, limit + 1), at = cut.lastIndexOf(" ");
  return (at > limit * 0.5 ? cut.slice(0, at) : title.slice(0, limit)).trim();
}

/** The seller's own words, joined for a site with a single description box. Nothing is added or rewritten. */
export function listingText(l: { description: string; accessories: string[]; defects: string[] }) {
  return [l.description.trim(), l.accessories.length ? `Included: ${l.accessories.join(", ")}` : "", l.defects.length ? `Known issues: ${l.defects.join("; ")}` : ""].filter(Boolean).join("\n\n");
}

/** The one listing a pasted link points at, or null. Tracking is dropped, so the same listing always gets the same `ref`. */
export function listingLink(raw: string): { id: MarketplaceId | "reverb"; name: string; url: string; ref: string } | null {
  const text = raw.trim();
  let site: { id: MarketplaceId | "reverb"; name: string } | undefined = MARKETPLACES.find((m) => postingUrl(m.id, text)), u: URL;
  try { u = new URL(text); } catch { return null; }
  if (!site && u.protocol === "https:" && !u.username && !u.password && !u.port && /^(www\.)?reverb\.com$/i.test(u.hostname)) site = { id: "reverb", name: "Reverb" };
  const path = u.pathname.replace(/\/+$/, "");
  // A search page or the front page isn't something to make an offer on.
  if (!site || path.length < 3 || /\/(search|sch|login|signin|create)(\/|$)/i.test(path) || /^\/marketplace(\/(?!item\/\d)[^/]*)?$/i.test(path)) return null;
  const number = /\/(?:item|itm|detail|listing)\/(?:[^/]*\/)?([\w-]{6,})/i.exec(path)?.[1];
  return { id: site.id, name: site.name, url: `https://${u.hostname.toLowerCase()}${path}`, ref: number ?? `${u.hostname.toLowerCase().replace(/^(www|m)\./, "")}${path}`.slice(0, 200) };
}
