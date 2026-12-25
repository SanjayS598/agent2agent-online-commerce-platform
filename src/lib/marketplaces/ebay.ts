import "server-only";
import { createHmac } from "node:crypto";
import { db } from "@/lib/supabase/admin";
import { publicEnv, serverEnv } from "@/lib/env";
import { decryptSecret, encryptSecret, safeEqual, sha256 } from "@/lib/security/crypto";
import { HttpError } from "@/lib/errors";
import { log } from "@/lib/log";
import { EBAY_CONDITION, ebaySku } from "./rules";

/**
 * eBay's selling API, acting for a member who connected their own account.
 * Listing, repricing and relisting always follow a click by that member. The agent only answers offers from buyers,
 * inside the seller's own minimum, and by itself only when the seller lets it sell without asking.
 */
export function ebayHosts() {
  const t = serverEnv.ebayTestHost;
  if (t) return { api: t, apim: t, apiz: t, auth: t, web: "https://www.ebay.com" };
  const s = serverEnv.ebaySandbox ? "sandbox." : "";
  return { api: `https://api.${s}ebay.com`, apim: `https://apim.${s}ebay.com`, apiz: `https://apiz.${s}ebay.com`, auth: `https://auth.${s}ebay.com`, web: `https://www.${s}ebay.com` };
}
const hasApp = () => !!(serverEnv.ebayClientId && serverEnv.ebayClientSecret);
export const ebaySellingEnabled = () => hasApp() && !!serverEnv.ebayRuName;

const SCOPE = "https://api.ebay.com/oauth/api_scope";
const SELL_SCOPES = [SCOPE, `${SCOPE}/sell.inventory`, `${SCOPE}/sell.account.readonly`, `${SCOPE}/commerce.identity.readonly`].join(" ");
const MARKET = "EBAY_US", TREE = "0";

interface Tokens { access_token: string; expires_in: number; refresh_token?: string }
export class EbayAuthError extends HttpError { constructor() { super(409, "ebay_reconnect", "eBay needs you to connect your account again."); } }

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${ebayHosts().api}/identity/v1/oauth2/token`, {
    method: "POST", signal: AbortSignal.timeout(10_000), cache: "no-store",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${serverEnv.ebayClientId}:${serverEnv.ebayClientSecret}`).toString("base64")}` },
    body: new URLSearchParams(body),
  });
  if (r.ok) return (await r.json()) as Tokens;
  const err = ((await r.json().catch(() => ({}))) as { error?: string }).error;
  if (err === "invalid_grant") throw new EbayAuthError();
  throw new Error(`eBay sign-in failed (${r.status})`);
}

let app: { value: string; until: number } | null = null;
/** The app's own token, for searching and reading categories. */
export async function ebayAppToken() {
  if (app && app.until > Date.now() + 60_000) return app.value;
  const t = await tokenRequest({ grant_type: "client_credentials", scope: SCOPE });
  app = { value: t.access_token, until: Date.now() + t.expires_in * 1000 };
  return app.value;
}

// ── Connecting ───────────────────────────────────────────────────────────

export const EBAY_COOKIE = "ex_ebay_flow";
/** Remembers that they set off from the marketplace, to bring them back there. */
export const EBAY_FROM = "ex_ebay_from";
const sign = (v: string) => createHmac("sha256", serverEnv.encryptionKey).update(`ebay-flow:${v}`).digest("base64url");
/** Ties the trip to eBay to the member who started it, so nobody can attach their eBay account to someone else. */
export function sealState(state: string, userId: string, now = Date.now()) { const v = Buffer.from(JSON.stringify({ state, userId, exp: now + 10 * 60_000 })).toString("base64url"); return `${v}.${sign(v)}`; }
export function checkState(cookie: string | undefined, state: string | null, userId: string, now = Date.now()) {
  const [v, mac] = (cookie ?? "").split(".");
  if (!v || !mac || !state || !safeEqual(mac, sign(v))) return false;
  const f = JSON.parse(Buffer.from(v, "base64url").toString()) as { state: string; userId: string; exp: number };
  return f.exp > now && f.userId === userId && safeEqual(f.state, state);
}
export function consentUrl(state: string) {
  const u = new URL(`${ebayHosts().auth}/oauth2/authorize`);
  u.search = new URLSearchParams({ client_id: serverEnv.ebayClientId!, response_type: "code", redirect_uri: serverEnv.ebayRuName!, scope: SELL_SCOPES, state }).toString();
  return u.toString();
}
export async function connectEbay(userId: string, code: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: serverEnv.ebayRuName! });
  if (!t.refresh_token) throw new Error("eBay returned no refresh token");
  // The account name is a nicety; a failure here must not lose the connection.
  let who: { userId?: string; username?: string } = {};
  try {
    const r = await fetch(`${ebayHosts().apiz}/commerce/identity/v1/user/`, { headers: { authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (r.ok) who = await r.json(); else log.warn("ebay identity failed", { status: r.status });
  } catch (e) { log.warn("ebay identity failed", { error: (e as Error).message }); }
  const { error } = await db().from("marketplace_connections").upsert({
    user_id: userId, marketplace: "ebay", status: "active", account_name: who.username ?? null, external_user_id: who.userId ?? null,
    refresh_token_enc: encryptSecret(t.refresh_token), access_token_enc: encryptSecret(t.access_token), access_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
  }, { onConflict: "user_id,marketplace" });
  if (error) throw error;
}

async function memberToken(userId: string, force = false) {
  const { data: c } = await db().from("marketplace_connections").select("id, status, refresh_token_enc, access_token_enc, access_expires_at").eq("user_id", userId).eq("marketplace", "ebay").maybeSingle();
  if (!c || c.status !== "active" || !c.refresh_token_enc) throw new EbayAuthError();
  if (!force && c.access_token_enc && c.access_expires_at && new Date(c.access_expires_at).getTime() > Date.now() + 120_000) return decryptSecret(c.access_token_enc);
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptSecret(c.refresh_token_enc) });
    await db().from("marketplace_connections").update({ access_token_enc: encryptSecret(t.access_token), access_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString() }).eq("id", c.id);
    return t.access_token;
  } catch (e) {
    if (e instanceof EbayAuthError) await db().from("marketplace_connections").update({ status: "expired", access_token_enc: null, refresh_token_enc: null }).eq("id", c.id);
    throw e;
  }
}
/** True while eBay still honours the member's connection. Asks eBay, not our cache. */
export async function stillConnected(userId: string) {
  try { await memberToken(userId, true); return true; } catch (e) { if (e instanceof EbayAuthError) return false; throw e; }
}

// ── Calls ────────────────────────────────────────────────────────────────

interface EbayError { errorId: number; message?: string; longMessage?: string; parameters?: { name: string; value: string }[] }
class EbayCallError extends HttpError {
  constructor(public httpStatus: number, public errors: EbayError[]) { super(422, "ebay_refused", `eBay said: ${errors[0]?.longMessage ?? errors[0]?.message ?? `the request failed (${httpStatus})`}`); }
}
async function call<T>(token: string, method: string, url: string, body?: unknown): Promise<{ data: T; location: string | null }> {
  let r: Response;
  try {
    r = await fetch(url, {
      method, cache: "no-store", signal: AbortSignal.timeout(20_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, accept: "application/json", "accept-language": "en-US", ...(body === undefined ? {} : { "content-type": "application/json", "content-language": "en-US" }) },
    });
  } catch { throw new HttpError(502, "ebay_unreachable", "eBay didn't answer. Try again in a minute."); }
  const text = await r.text();
  let json: unknown = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* eBay sends HTML when it's down */ }
  if (r.status === 401) throw new EbayAuthError();
  if (!r.ok) { const errors = (json as { errors?: EbayError[] }).errors ?? []; log.warn("ebay call failed", { path: new URL(url).pathname, status: r.status, ids: errors.map((e) => e.errorId) }); throw new EbayCallError(r.status, errors); }
  return { data: json as T, location: r.headers.get("location") };
}
const inv = (p: string) => `${ebayHosts().api}/sell/inventory/v1${p}`;

export interface EbayAspect { name: string; many: boolean; free: boolean; values: string[] }
export interface EbayPrep { categories: { id: string; name: string }[]; categoryId: string | null; aspects: EbayAspect[]; conditions: { id: string; name: string }[] }
/** What eBay needs to know before it accepts this item: its category, that category's conditions, and the details it insists on. */
export async function prepareEbay(q: { title: string; categoryId?: string }): Promise<EbayPrep> {
  const t = await ebayAppToken(), tax = `${ebayHosts().api}/commerce/taxonomy/v1/category_tree/${TREE}`;
  const { data: s } = await call<{ categorySuggestions?: { category: { categoryId: string; categoryName: string }; categoryTreeNodeAncestors?: { categoryName: string }[] }[] }>(t, "GET", `${tax}/get_category_suggestions?q=${encodeURIComponent(q.title)}`);
  const categories = (s.categorySuggestions ?? []).slice(0, 8).map((c) => ({ id: c.category.categoryId, name: [...(c.categoryTreeNodeAncestors ?? []).map((a) => a.categoryName).reverse().slice(-2), c.category.categoryName].join(" / ") }));
  const categoryId = q.categoryId && /^\d{1,12}$/.test(q.categoryId) ? q.categoryId : categories[0]?.id ?? null;
  if (!categoryId) return { categories, categoryId, aspects: [], conditions: [] };
  const [{ data: a }, { data: c }] = await Promise.all([
    call<{ aspects?: { localizedAspectName: string; aspectConstraint?: { aspectRequired?: boolean; aspectMode?: string; itemToAspectCardinality?: string }; aspectValues?: { localizedValue: string }[] }[] }>(t, "GET", `${tax}/get_item_aspects_for_category?category_id=${categoryId}`),
    call<{ itemConditionPolicies?: { itemConditions?: { conditionId: string; conditionDescription: string }[] }[] }>(t, "GET", `${ebayHosts().api}/sell/metadata/v1/marketplace/${MARKET}/get_item_condition_policies?filter=${encodeURIComponent(`categoryIds:{${categoryId}}`)}`),
  ]);
  return {
    categories, categoryId,
    aspects: (a.aspects ?? []).filter((x) => x.aspectConstraint?.aspectRequired).map((x) => ({ name: x.localizedAspectName, many: x.aspectConstraint?.itemToAspectCardinality === "MULTI", free: x.aspectConstraint?.aspectMode !== "SELECTION_ONLY", values: (x.aspectValues ?? []).slice(0, 200).map((v) => v.localizedValue) })),
    conditions: (c.itemConditionPolicies?.[0]?.itemConditions ?? []).filter((x) => EBAY_CONDITION[x.conditionId]).map((x) => ({ id: x.conditionId, name: x.conditionDescription })),
  };
}

type Policy = { categoryTypes?: { name?: string; default?: boolean }[] } & Record<string, unknown>;
/** The member's own shipping, payment and return rules on eBay. Amidly uses their defaults and never writes any. */
async function policies(token: string) {
  const kinds = [["fulfillment_policy", "fulfillmentPolicies", "fulfillmentPolicyId"], ["payment_policy", "paymentPolicies", "paymentPolicyId"], ["return_policy", "returnPolicies", "returnPolicyId"]] as const;
  const setup = new HttpError(409, "ebay_policies", "Your eBay account needs a shipping, payment and return policy first. Set them up on eBay under Account, Business policies, then try again.");
  const out: Record<string, string> = {};
  for (const [path, list, id] of kinds) {
    let rows: Policy[];
    try { rows = (await call<Record<string, Policy[]>>(token, "GET", `${ebayHosts().api}/sell/account/v1/${path}?marketplace_id=${MARKET}`)).data[list] ?? []; }
    catch (e) { if (e instanceof EbayCallError && e.httpStatus < 500) throw setup; throw e; }
    const general = rows.filter((p) => !p.categoryTypes?.length || p.categoryTypes.some((c) => c.name !== "MOTORS_VEHICLES"));
    const pick = general.find((p) => p.categoryTypes?.some((c) => c.default)) ?? general[0];
    if (!pick) throw setup;
    out[id] = String(pick[id]);
  }
  return out;
}

async function ensureLocation(token: string, userId: string, postalCode: string) {
  const key = `amidly${postalCode}${sha256(userId).slice(0, 8)}`;
  try { await call(token, "GET", inv(`/location/${key}`)); }
  catch (e) {
    if (!(e instanceof EbayCallError) || e.httpStatus !== 404) throw e;
    try { await call(token, "POST", inv(`/location/${key}`), { location: { address: { postalCode, country: "US" } }, name: `ZIP ${postalCode}`, merchantLocationStatus: "ENABLED", locationTypes: ["WAREHOUSE"] }); }
    catch (x) { if (!(x instanceof EbayCallError) || x.httpStatus !== 409) throw x; }
  }
  return key;
}

/** Copies a photo to eBay's own hosting, since our links to private photos expire within the hour. */
async function hostImage(token: string, url: string) {
  const { data, location } = await call<{ imageUrl?: string }>(token, "POST", `${ebayHosts().apim}/commerce/media/v1_beta/image/create_image_from_url`, { imageUrl: url });
  if (data.imageUrl) return data.imageUrl;
  const id = location?.split("/").pop();
  const again = id ? (await call<{ imageUrl?: string }>(token, "GET", `${ebayHosts().apim}/commerce/media/v1_beta/image/${encodeURIComponent(id)}`)).data.imageUrl : undefined;
  if (!again) throw new HttpError(502, "ebay_photo", "eBay couldn't take one of the photos. Try again.");
  return again;
}

export interface EbayDraft { takeOffers?: boolean; listingId: string; title: string; description: string; priceCents: number; categoryId: string; conditionId: string; conditionNote: string; aspects: Record<string, string[]>; photoUrls: string[]; postalCode: string; weightOz: number | null }
const money = (c: number) => ({ value: (c / 100).toFixed(2), currency: "USD" });

/** Creates the listing on eBay. `onOffer` saves eBay's id before going live, so a crash in between can't leave a listing we don't know about. */
export async function publishToEbay(userId: string, d: EbayDraft, onOffer: (offerId: string) => Promise<void>) {
  const token = await memberToken(userId), sku = ebaySku(d.listingId);
  const [listingPolicies, merchantLocationKey] = await Promise.all([policies(token), ensureLocation(token, userId, d.postalCode)]);
  const imageUrls: string[] = [];
  for (const u of d.photoUrls.slice(0, 12)) imageUrls.push(await hostImage(token, u));
  await call(token, "PUT", inv(`/inventory_item/${sku}`), {
    availability: { shipToLocationAvailability: { quantity: 1 } }, condition: EBAY_CONDITION[d.conditionId],
    ...(d.conditionNote && d.conditionId !== "1000" ? { conditionDescription: d.conditionNote.slice(0, 1000) } : {}),
    ...(d.weightOz ? { packageWeightAndSize: { weight: { value: d.weightOz, unit: "OUNCE" } } } : {}),
    product: { title: d.title, description: d.description, aspects: d.aspects, imageUrls },
  });
  const offer = { sku, marketplaceId: MARKET, format: "FIXED_PRICE", availableQuantity: 1, categoryId: d.categoryId, listingPolicies: { ...listingPolicies, ...(d.takeOffers ? { bestOfferTerms: { bestOfferEnabled: true } } : {}) }, merchantLocationKey, listingDuration: "GTC", pricingSummary: { price: money(d.priceCents) } };
  let offerId = await findOffer(token, sku);
  if (offerId) await call(token, "PUT", inv(`/offer/${offerId}`), offer);
  else offerId = (await call<{ offerId: string }>(token, "POST", inv("/offer"), offer)).data.offerId;
  await onOffer(offerId);
  const { data } = await call<{ listingId: string }>(token, "POST", inv(`/offer/${offerId}/publish`), {});
  return { offerId, listingId: data.listingId, url: `${ebayHosts().web}/itm/${data.listingId}` };
}
async function findOffer(token: string, sku: string) {
  try { return (await call<{ offers?: { offerId: string }[] }>(token, "GET", inv(`/offer?sku=${sku}&marketplace_id=${MARKET}`))).data.offers?.[0]?.offerId ?? null; }
  catch (e) { if (e instanceof EbayCallError && e.httpStatus === 404) return null; throw e; }
}

export async function ebayOffer(userId: string, offerId: string) {
  const { data: o } = await call<{ status: string; listing?: { listingId?: string; listingStatus?: string; soldQuantity?: number } }>(await memberToken(userId), "GET", inv(`/offer/${offerId}`));
  const st = o.listing?.listingStatus;
  return { sold: (o.listing?.soldQuantity ?? 0) > 0, live: o.status === "PUBLISHED" && (!st || st === "ACTIVE"), listingId: o.listing?.listingId ?? null };
}
/** Takes a listing off eBay. Already gone counts as done. */
export async function withdrawFromEbay(userId: string, offerId: string) {
  try { await call(await memberToken(userId), "POST", inv(`/offer/${offerId}/withdraw`), {}); }
  catch (e) { if (!(e instanceof EbayCallError) || e.httpStatus >= 500 || (await ebayOffer(userId, offerId)).live) throw e; }
}
/** Puts a withdrawn listing back up, or changes the price of a live one. */
export async function repriceOnEbay(userId: string, offerId: string, priceCents: number) {
  const token = await memberToken(userId), { data } = await call<Record<string, unknown>>(token, "GET", inv(`/offer/${offerId}`));
  // Only the fields eBay lets us write; the rest of the reply is read-only.
  const keep = Object.fromEntries(["availableQuantity", "categoryId", "listingDescription", "listingDuration", "listingPolicies", "merchantLocationKey"].filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));
  await call(token, "PUT", inv(`/offer/${offerId}`), { ...keep, pricingSummary: { price: money(priceCents) } });
}
export async function republishOnEbay(userId: string, offerId: string, priceCents: number) {
  await repriceOnEbay(userId, offerId, priceCents);
  const { data } = await call<{ listingId: string }>(await memberToken(userId), "POST", inv(`/offer/${offerId}/publish`), {});
  return { listingId: data.listingId, url: `${ebayHosts().web}/itm/${data.listingId}` };
}

// ── Offers from buyers ───────────────────────────────────────────────────
// Best Offers are only in eBay's older XML API, which takes the same member token.

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const unxml = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const tag = (s: string, name: string) => { const m = s.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`)); return m ? unxml(m[1].trim()) : null; };
async function trading(userId: string, name: string, body: string) {
  let r: Response;
  try {
    r = await fetch(`${ebayHosts().api}/ws/api.dll`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(20_000), body: `<?xml version="1.0" encoding="utf-8"?><${name}Request xmlns="urn:ebay:apis:eBLBaseComponents">${body}</${name}Request>`,
      headers: { "content-type": "text/xml", "x-ebay-api-call-name": name, "x-ebay-api-siteid": "0", "x-ebay-api-compatibility-level": "1489", "x-ebay-api-iaf-token": await memberToken(userId) },
    });
  } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, "ebay_unreachable", "eBay didn't answer. Try again in a minute."); }
  const text = await r.text(), ack = tag(text, "Ack");
  if (ack === "Success" || ack === "Warning") return text;
  if (!ack) throw new HttpError(502, "ebay_unreachable", "eBay didn't answer. Try again in a minute.");
  const code = Number(tag(text, "ErrorCode")), message = tag(text, "LongMessage") ?? tag(text, "ShortMessage") ?? "the request failed";
  log.warn("ebay call failed", { path: name, ids: [code] });
  if ([931, 932, 21916984, 21917053].includes(code)) throw new EbayAuthError();
  throw new EbayCallError(r.status, [{ errorId: code, longMessage: message }]);
}
export interface EbayBestOffer { id: string; priceCents: number; message: string | null; buyerRef: string }
/** Offers waiting for the seller's answer on one listing. Buyers are kept as a code, never by name. */
export async function ebayBestOffers(userId: string, itemId: string): Promise<EbayBestOffer[]> {
  let text: string;
  try { text = await trading(userId, "GetBestOffers", `<ItemID>${xml(itemId)}</ItemID><BestOfferStatus>Active</BestOfferStatus><DetailLevel>ReturnAll</DetailLevel>`); }
  // eBay answers with an error when a listing simply has no offers.
  catch (e) { if (e instanceof EbayCallError) return []; throw e; }
  return [...text.matchAll(/<BestOffer>([\s\S]*?)<\/BestOffer>/g)].map(([, b]) => b).filter((b) => tag(b, "BestOfferCodeType") !== "SellerCounterOffer" && /<Price[^>]*currencyID="USD"/.test(b) && Number(tag(b, "Quantity") ?? 1) === 1).map((b) => ({
    id: tag(b, "BestOfferID") ?? "", priceCents: Math.round(Number(tag(b, "Price")) * 100), message: tag(b, "BuyerMessage")?.slice(0, 500) || null, buyerRef: sha256(tag(b, "UserID") ?? tag(b, "BestOfferID") ?? "").slice(0, 16),
  })).filter((o) => o.id && o.priceCents > 0);
}
export async function answerEbayOffer(userId: string, a: { itemId: string; offerId: string; action: "Accept" | "Counter" | "Decline"; priceCents: number | null; message: string }) {
  await trading(userId, "RespondToBestOffer", `<ItemID>${xml(a.itemId)}</ItemID><BestOfferID>${xml(a.offerId)}</BestOfferID><Action>${a.action}</Action>${a.action === "Counter" ? `<CounterOfferPrice currencyID="USD">${(a.priceCents! / 100).toFixed(2)}</CounterOfferPrice><CounterOfferQuantity>1</CounterOfferQuantity>` : ""}${a.message ? `<SellerResponse>${xml(a.message)}</SellerResponse>` : ""}`);
}

// ── Account deletion notices ─────────────────────────────────────────────

export const deletionEndpoint = () => `${publicEnv.appUrl.replace(/\/$/, "")}/api/webhooks/ebay`;
export const deletionChallenge = (code: string, token: string, endpoint: string) => sha256(code + token + endpoint);
