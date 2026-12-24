import { z } from "zod";
import { route, zMoneyCents, zText, notFound, bad, forbidden, conflict } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { emit } from "@/lib/domain/events";
import { logActivity } from "@/lib/domain/activity";
import { assertAllowed, publishListing } from "@/lib/domain/missions";
import { feeBpsFor } from "@/lib/domain/plans";
import { floorPrice, typicalSellerShipping } from "@/lib/domain/selling";
import { minPriceForNet, sellerNet } from "@/lib/domain/fees";
import { usd } from "@/lib/money";
import type { Listing, ListingPrivate } from "@/lib/domain/types";
import { zStrategy } from "../route";

export const PATCH = route({
  auth: "user_or_key", scope: "listings:write",
  body: z.discriminatedUnion("action", [
    z.object({
      action: z.literal("update"), title: zText(120).min(3).optional(), description: zText(4000).optional(), defects: z.array(zText(200).min(1)).max(20).optional(), accessories: z.array(zText(80).min(1)).max(20).optional(),
      priceCents: zMoneyCents.optional(), minNetCents: zMoneyCents.optional(), autoSell: z.boolean().optional(), strategy: zStrategy.optional(), deadlineAt: z.string().datetime().nullish(),
      allowAutoReduce: z.boolean().optional(), autoReduce: z.object({ every_hours: z.number().int().min(12).max(1440), step_pct: z.number().min(1).max(25) }).nullish(), maxReductionPct: z.number().int().min(1).max(90).optional(),
      allowShippingNegotiation: z.boolean().optional(), comparableRequiresApproval: z.boolean().optional(), shippingPayer: z.enum(["buyer", "seller", "split"]).optional(), acceptsReturns: z.boolean().optional(),
    }),
    z.object({ action: z.literal("withdraw") }),
    z.object({ action: z.literal("publish") }),
    z.object({ action: z.literal("relist") }),
  ]),
}, async ({ userId, params, body, via }) => {
  const { data } = await db().from("listings").select("*, listing_private(*)").eq("id", params.id).maybeSingle();
  if (!data || data.seller_user_id !== userId) throw notFound("Listing");
  const l = data as Listing & { flagged: boolean };
  const lp = (Array.isArray(data.listing_private) ? data.listing_private[0] : data.listing_private) as ListingPrivate;
  // An external agent may adjust the asking price or take a listing down. Everything else is the owner's decision.
  if (via === "api_key") {
    const only = body.action === "withdraw" || (body.action === "update" && Object.keys(body).every((k) => k === "action" || k === "priceCents"));
    if (!only) throw forbidden("Only you can publish a listing or change its details and terms.");
  }
  switch (body.action) {
    case "update": {
      if (!["active", "draft", "withdrawn"].includes(l.status)) throw bad("This listing is mid-deal and can't be edited.");
      if (body.title !== undefined || body.description !== undefined) await assertAllowed(`${body.title ?? l.title} ${body.description ?? l.description}`, l.category);
      const strategy = body.strategy ?? l.strategy, deadline = body.deadlineAt === undefined ? l.deadline_at : body.deadlineAt;
      if (strategy === "deadline" && !deadline) throw bad("Choose the date you need it sold by.");
      const price = body.priceCents ?? l.price_cents, payer = body.shippingPayer ?? l.shipping_payer;
      const [fee, ship] = await Promise.all([feeBpsFor(userId), typicalSellerShipping({ ...l, shipping_payer: payer })]);
      const minNet = body.minNetCents ?? lp.min_net_cents;
      const floor = minNet ? minPriceForNet(minNet, fee, ship) : floorPrice(lp, fee, ship);
      if (floor > price) throw bad(minNet ? `At ${usd(price)} you'd receive about ${usd(sellerNet(price, fee, ship))}, which is under your ${usd(minNet)} minimum.` : "Your minimum can't be above the asking price.", "min_above_price");
      const allow = body.allowAutoReduce ?? lp.allow_auto_reduce;
      const rule = !allow ? null : body.autoReduce ? { ...body.autoReduce, last_at: new Date().toISOString() } : l.auto_reduce ?? { every_hours: 168, step_pct: 5, last_at: new Date().toISOString() };
      const { error } = await db().from("listings").update({
        price_cents: price, strategy, deadline_at: deadline, shipping_payer: payer, auto_reduce: rule, ...(body.title !== undefined ? { title: body.title } : {}), ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.defects ? { disclosures: body.defects } : {}), ...(body.accessories ? { accessories: body.accessories } : {}), ...(body.acceptsReturns !== undefined ? { accepts_returns: body.acceptsReturns } : {}),
      }).eq("id", l.id).in("status", ["active", "draft", "withdrawn"]);
      if (error) throw new Error(error.message);
      await db().from("listing_private").update({
        min_price_cents: floor, min_net_cents: minNet, allow_auto_reduce: allow, max_reduction_pct: allow ? body.maxReductionPct ?? (lp.max_reduction_pct || 20) : 0, updated_at: new Date().toISOString(),
        // The seller choosing a new price resets what "total reduction" is measured from.
        ...(body.priceCents && body.priceCents !== l.price_cents && via === "session" ? { original_price_cents: price } : {}), ...(body.autoSell !== undefined ? { auto_sell: body.autoSell } : {}),
        ...(body.allowShippingNegotiation !== undefined ? { allow_shipping_negotiation: body.allowShippingNegotiation } : {}), ...(body.comparableRequiresApproval !== undefined ? { comparable_requires_approval: body.comparableRequiresApproval } : {}),
      }).eq("listing_id", l.id);
      if (price !== l.price_cents) {
        await logActivity({ userId, type: "listing.repriced", title: `${l.title} now ${usd(price)}, was ${usd(l.price_cents)}`, refs: { listing_id: l.id } });
        if (l.status === "active") await emit("listing.updated", { listing_id: l.id }, { dedupeKey: `listing:${l.id}:upd:${price}:${Math.floor(Date.now() / 60000)}` });
      }
      return { ok: true };
    }
    case "withdraw": {
      const { data: done } = await db().from("listings").update({ status: "withdrawn" }).eq("id", l.id).in("status", ["active", "draft"]).select("id");
      if (!done?.length) throw bad("Only active listings can be withdrawn. A reserved one is mid-deal.");
      await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: "Seller withdrew the listing" }).eq("listing_id", l.id).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]);
      if (l.mission_id) await db().from("missions").update({ status: "PAUSED" }).eq("id", l.mission_id).in("status", ["ACTIVE", "NEGOTIATING"]);
      await db().from("inventory_items").update({ visibility: "private" }).eq("id", l.item_id);
      await logActivity({ userId, type: "listing.withdrawn", title: `Withdrew ${l.title}`, refs: { listing_id: l.id } });
      return { ok: true };
    }
    case "publish": {
      if (!(await publishListing(l.id, userId))) throw conflict("This listing can't be published right now.", "not_publishable");
      return { ok: true };
    }
    case "relist": {
      if (l.flagged) throw forbidden("This listing was removed by moderation.");
      const { data: item } = await db().from("inventory_items").select("never_sell").eq("id", l.item_id).single();
      if (item?.never_sell) throw conflict("You marked this item as never sell.", "never_sell");
      await assertAllowed(`${l.title} ${l.description}`, l.category);
      const { data: done, error } = await db().from("listings").update({ status: "active", published_at: new Date().toISOString() }).eq("id", l.id).eq("status", "withdrawn").select("id");
      if (error?.code === "23505") throw conflict("This item already has another listing.", "already_listed");
      if (!done?.length) throw bad("Only withdrawn listings can be relisted.");
      await db().from("inventory_items").update({ visibility: "listed" }).eq("id", l.item_id);
      if (l.mission_id) await db().from("missions").update({ status: "ACTIVE" }).eq("id", l.mission_id).eq("status", "PAUSED");
      await emit("listing.created", { listing_id: l.id }, { dedupeKey: `listing:${l.id}:relist:${Date.now()}` });
      return { ok: true };
    }
  }
});
