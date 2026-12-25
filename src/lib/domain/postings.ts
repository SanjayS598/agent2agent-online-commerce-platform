import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { usd } from "@/lib/money";
import { HttpError, conflict } from "@/lib/errors";
import { MARKETPLACE, listingText, type MarketplaceId } from "@/lib/marketplaces/catalog";
import { nextStep, type PostingStatus } from "@/lib/marketplaces/rules";
import { ebayOffer, EbayAuthError, publishToEbay, republishOnEbay, repriceOnEbay, withdrawFromEbay } from "@/lib/marketplaces/ebay";
import { logActivity, notify } from "./activity";
import { emit } from "./events";
import { syncEbayOffers } from "./outside";
import { OPEN_NEGOTIATION } from "./states";
import type { Listing } from "./types";

type ListingBits = Pick<Listing, "id" | "title" | "status" | "item_id" | "mission_id">;
export interface Posting { id: string; user_id: string; listing_id: string; marketplace: MarketplaceId; automatic: boolean; status: PostingStatus; url: string | null; external_id?: string | null; offer_id: string | null; price_cents: number; last_error: string | null; checked_at: string | null }
type Row = Posting & { listings: ListingBits };
const COLS = "id, user_id, listing_id, marketplace, automatic, status, url, external_id, offer_id, price_cents, last_error, checked_at, listings!inner(id, title, status, item_id, mission_id)";
const CHECK_EVERY_MS = 4 * 60_000;

/** Changes a posting only if nobody else got there first. True when this call made the change. */
async function move(p: Pick<Posting, "id" | "status">, to: PostingStatus, extra: Record<string, unknown> = {}) {
  const { data } = await db().from("external_postings").update({ status: to, last_error: null, checked_at: new Date().toISOString(), ...extra }).eq("id", p.id).eq("status", p.status).select("id");
  return !!data?.length;
}

/** Ends a listing here and closes the talks around it. False if it's mid-deal or already gone. */
export async function withdrawListing(l: ListingBits, why = "Seller withdrew the listing") {
  const { data } = await db().from("listings").update({ status: "withdrawn" }).eq("id", l.id).in("status", ["active", "draft"]).select("id");
  if (!data?.length) return false;
  await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: why }).eq("listing_id", l.id).in("status", OPEN_NEGOTIATION);
  if (l.mission_id) await db().from("missions").update({ status: "PAUSED" }).eq("id", l.mission_id).in("status", ["ACTIVE", "NEGOTIATING"]);
  await db().from("inventory_items").update({ visibility: "private" }).eq("id", l.item_id);
  await emit("postings.sync", { listing_id: l.id }, { dedupeKey: `postings:${l.id}:off:${Date.now()}` });
  return true;
}

/** Sold over there: the item leaves Amidly, or the seller hears at once if it's also promised to someone here. */
export async function soldElsewhere(p: Posting, l: ListingBits) {
  if (!(await move(p, "sold"))) return;
  const site = MARKETPLACE[p.marketplace].name, link = `/marketplace/${l.id}`;
  await withdrawListing(l, "The item sold somewhere else");
  const { data: now } = await db().from("listings").select("status").eq("id", l.id).single();
  if (now?.status === "reserved" || now?.status === "sold") {
    await notify({ userId: p.user_id, priority: "action", title: `${l.title} sold twice`, body: `It sold on ${site} while a deal was open here. Cancel one of the two so nobody pays for an item they won't get.`, link });
  } else await notify({ userId: p.user_id, priority: "important", title: `${l.title} sold on ${site}`, body: "It's off Amidly now, so nobody else can buy it.", link });
  await logActivity({ userId: p.user_id, type: "posting.sold", title: `${l.title} sold on ${site}`, tone: "positive", refs: { listing_id: l.id } });
}

async function askToTakeDown(p: Row, reason: "deal" | "gone") {
  if (!(await move(p, "take_down", { automatic: false }))) return;
  const site = MARKETPLACE[p.marketplace].name;
  await notify({ userId: p.user_id, priority: "action", title: `Take ${p.listings.title} off ${site}`, body: reason === "deal" ? "It has a buyer here. Remove it there so it can't sell twice." : "It's no longer for sale here, but it's still up there.", link: `/marketplace/${p.listing_id}#elsewhere` });
}

async function step(p: Row) {
  const l = p.listings, site = MARKETPLACE[p.marketplace].name;
  if (p.status === "live" && p.automatic && p.offer_id) {
    const o = await ebayOffer(p.user_id, p.offer_id);
    if (o.sold) return soldElsewhere(p, l);
    if (!o.live) { // Ended on eBay itself.
      if (await move(p, "removed")) await notify({ userId: p.user_id, priority: "info", title: `${l.title} is no longer on ${site}`, body: "The listing there ended. It's still up here.", link: `/marketplace/${l.id}#elsewhere` });
      return;
    }
  }
  switch (nextStep(l, p)) {
    case "take_down":
      await withdrawFromEbay(p.user_id, p.offer_id!);
      // Someone may have bought it in the moment between looking and withdrawing.
      if ((await ebayOffer(p.user_id, p.offer_id!)).sold) return soldElsewhere(p, l);
      if (await move(p, l.status === "reserved" ? "paused" : "removed")) await logActivity({ userId: p.user_id, type: "posting.removed", title: `Took ${l.title} off ${site}`, detail: l.status === "reserved" ? "It has a buyer here." : "It's no longer for sale here.", refs: { listing_id: l.id } });
      return;
    case "ask_take_down": return askToTakeDown(p, l.status === "reserved" ? "deal" : "gone");
    case "close": await move(p, "removed"); return;
    case "still_live": await move(p, "live"); return;
    case "offer_back":
      if (await move(p, "removed")) await notify({ userId: p.user_id, priority: "important", title: `Put ${l.title} back on ${site}?`, body: "The deal here fell through, so it's for sale again.", link: `/marketplace/${l.id}#elsewhere` });
      return;
    default: if (p.status === "live" && p.automatic) { await syncEbayOffers({ ...p, external_id: p.external_id ?? null }); await db().from("external_postings").update({ checked_at: new Date().toISOString(), last_error: null }).eq("id", p.id); }
  }
}

/** Keeps every posting in line with the item's real state. One listing, or everything that's due. */
export async function syncPostings(listingId?: string) {
  const open = () => db().from("external_postings").select(COLS).limit(100);
  const sets = listingId
    ? [open().eq("listing_id", listingId).in("status", ["live", "take_down", "paused"])]
    : [
        open().in("status", ["live", "paused"]).neq("listings.status", "active"),
        open().eq("status", "take_down").eq("automatic", true),
        open().in("status", ["take_down", "paused"]).eq("listings.status", "active"),
        open().eq("status", "live").eq("automatic", true).or(`checked_at.is.null,checked_at.lt.${new Date(Date.now() - CHECK_EVERY_MS).toISOString()}`).order("checked_at", { nullsFirst: true }),
      ];
  const rows = new Map<string, Row>();
  for (const s of sets) for (const r of (must(await s, "postings") as unknown as Row[]) ?? []) rows.set(r.id, r);
  for (const p of rows.values()) {
    try { await step(p); }
    catch (e) {
      const lost = e instanceof EbayAuthError;
      log.warn("posting sync failed", { posting: p.id, marketplace: p.marketplace, error: (e as Error).message });
      const off = p.listings.status !== "active";
      // We can't reach it any more, so the seller has to. Anything else is retried on the next pass.
      if (lost && off) await askToTakeDown(p, p.listings.status === "reserved" ? "deal" : "gone");
      else if (lost) {
        await db().from("external_postings").update({ automatic: false, last_error: "eBay is disconnected, so Amidly can't see sales there." }).eq("id", p.id);
        await notify({ userId: p.user_id, priority: "important", title: "Reconnect eBay", body: "Amidly can't see your eBay sales or take listings down until you do.", link: "/connections", groupKey: "ebay-reconnect" });
      } else {
        await db().from("external_postings").update({ last_error: (e as Error).message.slice(0, 300), checked_at: new Date().toISOString() }).eq("id", p.id);
        if (off && !p.last_error) await notify({ userId: p.user_id, priority: "action", title: `Check ${p.listings.title} on ${MARKETPLACE[p.marketplace].name}`, body: "It's spoken for here, and Amidly couldn't take it down there yet. Amidly keeps trying, but you can remove it yourself.", link: `/marketplace/${p.listing_id}#elsewhere` });
      }
    }
  }
  if (!listingId) await clearStuck();
}

/** A server that stopped halfway through publishing leaves a row behind. Find out what really happened. */
async function clearStuck() {
  const { data } = await db().from("external_postings").select(COLS).eq("status", "publishing").lt("updated_at", new Date(Date.now() - 10 * 60_000).toISOString()).limit(20);
  for (const p of (data ?? []) as unknown as Row[]) {
    try {
      const o = p.offer_id ? await ebayOffer(p.user_id, p.offer_id) : null;
      if (o?.live || o?.sold) await move(p, "live", { external_id: o.listingId, url: o.listingId ? `https://www.ebay.com/itm/${o.listingId}` : null, checked_at: null });
      else await move(p, "removed");
    } catch (e) { log.warn("stuck posting", { posting: p.id, error: (e as Error).message }); }
  }
}

// ── What the seller does ─────────────────────────────────────────────────

const forSale = (l: Listing & { flagged?: boolean }) => { if (l.status !== "active" || l.flagged) throw conflict("Publish it on Amidly first. Then you can post it elsewhere.", "not_live"); };

/** The seller posted it themselves and gave us the link, so we can remind them to remove it. */
export async function trackPosting(l: Listing, marketplace: MarketplaceId, url: string) {
  forSale(l);
  must(await db().from("external_postings").upsert({ user_id: l.seller_user_id, listing_id: l.id, marketplace, automatic: false, status: "live", url, external_id: null, offer_id: null, price_cents: l.price_cents, last_error: null, posted_at: new Date().toISOString() }, { onConflict: "listing_id,marketplace" }), "posting");
  await emit("postings.sync", { listing_id: l.id }, { dedupeKey: `postings:${l.id}:new:${Date.now()}`, delayMs: 1000 });
}

export interface EbayInput { title: string; categoryId: string; conditionId: string; aspects: Record<string, string[]>; takeOffers?: boolean }
export async function postToEbay(l: Listing, input: EbayInput) {
  forSale(l);
  if (!/^\d{5}/.test(l.postal_code ?? "")) throw conflict("eBay needs the item's ZIP code. Add yours under Settings, Profile, then list again.", "no_zip");
  const { data: media } = await db().from("inventory_media").select("storage_path, url").eq("item_id", l.item_id).eq("kind", "image").order("position").limit(12);
  const photoUrls: string[] = [];
  for (const m of media ?? []) {
    if (m.storage_path) { const { data } = await db().storage.from("media").createSignedUrl(m.storage_path, 3600); if (data) photoUrls.push(data.signedUrl); }
    else if (m.url?.startsWith("https://")) photoUrls.push(m.url);
  }
  if (!photoUrls.length) throw conflict("eBay needs at least one photo of the item. Add one first.", "no_photo");
  const { data: old } = await db().from("external_postings").select("id, status").eq("listing_id", l.id).eq("marketplace", "ebay").maybeSingle();
  const fresh = { automatic: true, status: "publishing", price_cents: l.price_cents, last_error: null, url: null, external_id: null, posted_at: new Date().toISOString() };
  const claim = old
    ? await db().from("external_postings").update(fresh).eq("id", old.id).in("status", ["removed", "sold"]).select("id")
    : await db().from("external_postings").insert({ ...fresh, user_id: l.seller_user_id, listing_id: l.id, marketplace: "ebay" }).select("id");
  const id = claim.data?.[0]?.id as string | undefined;
  if (!id) throw conflict("This item is already on eBay, or on its way there.", "already_posted");
  try {
    const r = await publishToEbay(l.seller_user_id, {
      listingId: l.id, ...input, description: listingText({ description: l.description || l.title, accessories: l.accessories ?? [], defects: l.disclosures ?? [] }),
      conditionNote: (l.disclosures ?? []).join("; "), priceCents: l.price_cents, photoUrls, postalCode: l.postal_code!.slice(0, 5), weightOz: l.weight_oz,
    }, async (offerId) => { must(await db().from("external_postings").update({ offer_id: offerId }).eq("id", id), "offer"); });
    await db().from("external_postings").update({ status: "live", external_id: r.listingId, url: r.url, checked_at: new Date().toISOString() }).eq("id", id);
    await logActivity({ userId: l.seller_user_id, type: "posting.live", title: `${l.title} is on eBay`, detail: `At ${usd(l.price_cents)}`, tone: "positive", refs: { listing_id: l.id } });
    // It may have found a buyer here while eBay was working.
    await emit("postings.sync", { listing_id: l.id }, { dedupeKey: `postings:${l.id}:new:${Date.now()}` });
    return { url: r.url };
  } catch (e) {
    // A refusal means nothing went live. After a timeout we can't know, so the row stays and gets checked.
    const refused = e instanceof HttpError && e.code !== "ebay_unreachable";
    if (refused) await db().from("external_postings").update({ status: "removed", last_error: e.message.slice(0, 300) }).eq("id", id);
    if (e instanceof HttpError) throw e;
    log.error("ebay publish failed", { listing: l.id, error: (e as Error).message });
    throw new HttpError(502, "ebay_failed", "Couldn't finish listing on eBay. Check your eBay account before trying again.");
  }
}

async function ownPosting(l: Listing, marketplace: MarketplaceId) {
  const { data } = await db().from("external_postings").select("*").eq("listing_id", l.id).eq("marketplace", marketplace).maybeSingle();
  if (!data) throw new HttpError(404, "not_found", "That posting isn't here any more.");
  return data as Posting;
}
export async function takeDownPosting(l: Listing, marketplace: MarketplaceId) {
  const p = await ownPosting(l, marketplace);
  if (p.automatic && p.offer_id && ["live", "take_down"].includes(p.status)) {
    if ((await ebayOffer(l.seller_user_id, p.offer_id)).sold) { await soldElsewhere(p, l); return { sold: true }; }
    await withdrawFromEbay(l.seller_user_id, p.offer_id);
  }
  await move(p, "removed");
  return { sold: false };
}
/** The seller says it sold on a site we can't see into. */
export async function markSoldThere(l: Listing, marketplace: MarketplaceId) {
  const p = await ownPosting(l, marketplace);
  if (p.automatic || !["live", "take_down"].includes(p.status)) throw conflict("This posting isn't live.", "not_live");
  await soldElsewhere(p, l);
}
/** After a price change here. On eBay we change it; elsewhere the seller tells us they did. */
export async function matchPrice(l: Listing, marketplace: MarketplaceId) {
  forSale(l);
  const p = await ownPosting(l, marketplace);
  if (p.status !== "live") throw conflict("This posting isn't live.", "not_live");
  if (p.automatic && p.offer_id) await repriceOnEbay(l.seller_user_id, p.offer_id, l.price_cents);
  must(await db().from("external_postings").update({ price_cents: l.price_cents, last_error: null }).eq("id", p.id).select("id"), "price");
}
export async function putBack(l: Listing) {
  forSale(l);
  const p = await ownPosting(l, "ebay");
  if (!p.offer_id || !(await move(p.status === "removed" ? p : { ...p, status: "removed" }, "publishing", { automatic: true, price_cents: l.price_cents }))) throw conflict("This one has to be posted again from the start.", "not_paused");
  try {
    const r = await republishOnEbay(l.seller_user_id, p.offer_id, l.price_cents);
    await db().from("external_postings").update({ status: "live", external_id: r.listingId, url: r.url }).eq("id", p.id);
    await emit("postings.sync", { listing_id: l.id }, { dedupeKey: `postings:${l.id}:back:${Date.now()}` });
    return { url: r.url };
  } catch (e) {
    if (e instanceof HttpError && e.code !== "ebay_unreachable") await db().from("external_postings").update({ status: "removed", last_error: e.message.slice(0, 300) }).eq("id", p.id);
    throw e;
  }
}

/** Drops the eBay connection and its keys. Listings already on eBay stay up, and the seller looks after them. */
export async function disconnectEbay(userId: string) {
  must(await db().from("external_postings").update({ automatic: false }).eq("user_id", userId).eq("marketplace", "ebay").in("status", ["live", "take_down", "paused"]).select("id"), "postings");
  must(await db().from("marketplace_connections").delete().eq("user_id", userId).eq("marketplace", "ebay").select("id"), "connection");
}
/** After connecting again, postings made through the API go back to looking after themselves. */
export const resumeEbayPostings = (userId: string) => db().from("external_postings").update({ automatic: true, checked_at: null, last_error: null }).eq("user_id", userId).eq("marketplace", "ebay").in("status", ["live", "take_down"]).not("offer_id", "is", null);

/** Account deletion: take down what we put up, then forget the keys. */
export async function closeMarketplaces(userId: string) {
  const { data } = await db().from("external_postings").select("id, offer_id").eq("user_id", userId).eq("automatic", true).in("status", ["live", "take_down"]).not("offer_id", "is", null);
  for (const p of data ?? []) await withdrawFromEbay(userId, p.offer_id).catch((e) => log.warn("ebay takedown on delete failed", { posting: p.id, error: (e as Error).message }));
  await db().from("marketplace_connections").delete().eq("user_id", userId);
}
