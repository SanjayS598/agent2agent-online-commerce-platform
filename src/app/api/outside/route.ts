import { z } from "zod";
import { bad, notFound, route, zMoneyCents, zText } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { listingLink, MARKETPLACE_IDS } from "@/lib/marketplaces/catalog";
import { cachedOffer, type OutsideOffer } from "@/lib/marketplaces/search";
import { startBuying, startSelling, talkLink } from "@/lib/domain/outside";
import { LIVE_MISSION } from "@/lib/domain/states";
import type { Listing, Mission } from "@/lib/domain/types";

/** Sends the agent after something on another marketplace, or hands it a message a buyer sent there. */
export const POST = route({
  auth: "user", rate: [40, 300], idempotent: true,
  body: z.discriminatedUnion("side", [
    // The browser names an offer we already hold. Its price, title and link always come from the marketplace.
    z.object({ side: z.literal("buyer"), key: z.string().regex(/^[0-9a-f]{40}$/).optional(), externalId: z.string().max(80).optional(), offerId: z.string().uuid().optional(), maxTotalCents: zMoneyCents, targetCents: zMoneyCents.nullish() }),
    // Sites apps can't read. What the member typed only steers their own agent.
    z.object({ side: z.literal("pasted"), url: z.string().max(2000), title: zText(160).min(3), priceCents: zMoneyCents, shippingCents: z.number().int().min(0).max(1_000_000).nullish(), maxTotalCents: zMoneyCents }),
    z.object({ side: z.literal("seller"), listingId: z.string().uuid(), marketplace: z.enum(MARKETPLACE_IDS), message: zText(2000).min(1) }),
  ]),
}, async ({ userId, body }) => {
  if (body.side === "seller") {
    const { data } = await db().from("listings").select("*").eq("id", body.listingId).maybeSingle();
    if (!data || data.seller_user_id !== userId) throw notFound("Listing");
    return { href: talkLink(await startSelling(data as Listing, body.marketplace, body.message)) };
  }
  if (body.side === "pasted") {
    const l = listingLink(body.url);
    if (!l) throw bad("That isn't a link to a listing on a site we know.", "bad_link");
    const o: OutsideOffer = { source: l.id, externalId: l.ref, title: body.title, priceCents: body.priceCents, shippingCents: body.shippingCents || null, condition: null, sellerRating: null, takesOffers: true, image: null, url: l.url };
    return { href: talkLink((await startBuying(userId, o, { maxTotalCents: body.maxTotalCents })).id) };
  }
  let offer: OutsideOffer | null = null, mission: Mission | null = null;
  if (body.offerId) {
    const { data: o } = await db().from("external_offers").select("*").eq("id", body.offerId).eq("user_id", userId).maybeSingle();
    if (o) {
      offer = { source: o.source, externalId: o.external_id, title: o.title, priceCents: o.price_cents, shippingCents: o.shipping_cents, condition: o.condition, sellerRating: o.seller_rating, takesOffers: o.takes_offers, image: o.image_url, url: o.url };
      mission = (await db().from("missions").select("*").eq("id", o.mission_id).in("status", LIVE_MISSION).maybeSingle()).data as Mission | null;
    }
  } else if (body.key && body.externalId) offer = await cachedOffer(body.key, body.externalId);
  if (!offer) throw bad("That listing has moved on. Refresh and pick it again.", "offer_gone");
  return { href: talkLink((await startBuying(userId, offer, { maxTotalCents: body.maxTotalCents, targetCents: body.targetCents, mission })).id) };
});
