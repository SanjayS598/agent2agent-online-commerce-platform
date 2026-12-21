import { z } from "zod";
import { route, zMoneyCents, zText, forbidden, conflict } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { createListing } from "@/lib/domain/missions";
import { CATEGORY_BY_SLUG, CATALOG_BY_KEY } from "@/lib/catalog";

export const ListingBody = z.object({
  title: zText(120).min(3), description: zText(4000).default(""), category: z.string().refine((c) => !!CATEGORY_BY_SLUG[c], "Unknown category"),
  brand: zText(60).nullish(), productKey: z.string().max(60).nullish(), specs: z.record(z.string().max(40), z.union([z.string().max(120), z.number()])).default({}),
  condition: z.enum(["new", "like_new", "good", "fair", "poor"]), conditionNotes: zText(500).nullish(), defects: z.array(zText(200)).max(20).default([]),
  priceCents: zMoneyCents, minPriceCents: zMoneyCents, ships: z.boolean().default(true), localPickup: z.boolean().default(true),
  shippingPayer: z.enum(["buyer", "seller", "split"]).default("buyer"), strategy: z.enum(["quick", "max_price", "balanced", "deadline", "auto_reduce"]).default("balanced"),
  deadlineAt: z.string().datetime().nullish(), autoSell: z.boolean().default(false), itemId: z.string().uuid().nullish(),
  media: z.array(z.object({ storagePath: z.string().max(300) })).max(12).default([]), weightOz: z.number().int().min(1).max(2400).nullish(), publish: z.boolean().default(true),
  faq: z.array(z.object({ q: zText(200), a: zText(500) })).max(20).default([]),
}).refine((b) => b.minPriceCents <= b.priceCents, { message: "Your minimum can't be above the asking price", path: ["minPriceCents"] })
  .refine((b) => b.ships || b.localPickup, { message: "Offer shipping, local pickup, or both", path: ["ships"] });

export const POST = route({ auth: "user_or_key", scope: "listings:write", idempotent: true, body: ListingBody }, async ({ userId, body, via }) => {
  for (const m of body.media) if (!m.storagePath.startsWith(`${userId}/`)) throw forbidden("Media must be uploaded by you");
  if (body.itemId) {
    const { data: live } = await db().from("listings").select("id").eq("item_id", body.itemId).in("status", ["active", "reserved", "draft"]).limit(1);
    if (live?.length) throw conflict("This item already has a live listing.", "already_listed");
  }
  // External agents can list, but only a person can grant sell-without-asking consent.
  const autoSell = via === "api_key" ? false : body.autoSell;
  const product = body.productKey ? CATALOG_BY_KEY[body.productKey] : undefined;
  const { listing, mission } = await createListing(userId, { ...body, productKey: product?.key ?? null, autoSell, disclosures: body.defects, tags: [body.brand?.toLowerCase(), body.category].filter(Boolean) as string[] });
  return { listingId: listing.id, missionId: mission.id, status: listing.status };
});
