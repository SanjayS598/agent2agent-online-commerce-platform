import { z } from "zod";
import { route, zMoneyCents, zText, notFound, bad, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { emit } from "@/lib/domain/events";
import { logActivity } from "@/lib/domain/activity";
import { publishListing } from "@/lib/domain/missions";
import { usd } from "@/lib/money";

export const PATCH = route({
  auth: "user_or_key", scope: "listings:write",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("update"), priceCents: zMoneyCents.optional(), minPriceCents: zMoneyCents.optional(), description: zText(4000).optional(), autoSell: z.boolean().optional(), strategy: z.enum(["quick", "max_price", "balanced", "deadline", "auto_reduce"]).optional() }),
    z.object({ action: z.literal("withdraw") }),
    z.object({ action: z.literal("publish") }),
    z.object({ action: z.literal("relist") }),
  ]),
}, async ({ userId, params, body, via }) => {
  const { data: l } = await db().from("listings").select("*, listing_private(*)").eq("id", params.id).maybeSingle();
  if (!l || l.seller_user_id !== userId) throw notFound("Listing");
  const priv = (Array.isArray(l.listing_private) ? l.listing_private[0] : l.listing_private) as { min_price_cents: number; auto_sell: boolean } | null;
  switch (body.action) {
    case "update": {
      if (via === "api_key" && body.autoSell) throw forbidden("Only you can let your agent sell without asking.");
      const price = body.priceCents ?? l.price_cents;
      const min = body.minPriceCents ?? priv?.min_price_cents ?? price;
      if (min > price) throw bad("Your minimum can't be above the asking price");
      if (!["active", "draft", "withdrawn"].includes(l.status)) throw bad("This listing can't be edited right now.");
      await db().from("listings").update({ price_cents: price, ...(body.description !== undefined ? { description: body.description } : {}), ...(body.strategy ? { strategy: body.strategy } : {}) }).eq("id", l.id);
      await db().from("listing_private").update({ min_price_cents: min, ...(body.autoSell !== undefined ? { auto_sell: body.autoSell } : {}), updated_at: new Date().toISOString() }).eq("listing_id", l.id);
      if (body.priceCents && body.priceCents !== l.price_cents) {
        await logActivity({ userId, type: "listing.repriced", title: `${l.title}: ${usd(l.price_cents)} → ${usd(body.priceCents)}`, refs: { listing_id: l.id } });
        if (l.status === "active") await emit("listing.updated", { listing_id: l.id }, { dedupeKey: `listing:${l.id}:upd:${body.priceCents}` });
      }
      return { ok: true };
    }
    case "withdraw": {
      const { data } = await db().from("listings").update({ status: "withdrawn" }).eq("id", l.id).in("status", ["active", "draft"]).select("id");
      if (!data?.length) throw bad("Only active listings can be withdrawn (a reserved one is mid-deal).");
      await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: "Seller withdrew the listing" }).eq("listing_id", l.id).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]);
      if (l.mission_id) await db().from("missions").update({ status: "PAUSED" }).eq("id", l.mission_id).in("status", ["ACTIVE", "NEGOTIATING"]);
      await db().from("inventory_items").update({ visibility: "private" }).eq("id", l.item_id);
      await logActivity({ userId, type: "listing.withdrawn", title: `Withdrew ${l.title}`, refs: { listing_id: l.id } });
      return { ok: true };
    }
    case "publish": return { ok: await publishListing(l.id, userId) };
    case "relist": {
      const { data } = await db().from("listings").update({ status: "active", published_at: new Date().toISOString() }).eq("id", l.id).eq("status", "withdrawn").select("id");
      if (!data?.length) throw bad("Only withdrawn listings can be relisted.");
      await db().from("inventory_items").update({ visibility: "listed" }).eq("id", l.item_id);
      if (l.mission_id) await db().from("missions").update({ status: "ACTIVE" }).eq("id", l.mission_id).eq("status", "PAUSED");
      await emit("listing.created", { listing_id: l.id }, { dedupeKey: `listing:${l.id}:relist:${Date.now()}` });
      return { ok: true };
    }
  }
});
