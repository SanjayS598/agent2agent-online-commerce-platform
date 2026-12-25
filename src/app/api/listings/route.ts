import { z } from "zod";
import { route, zMoneyCents, zText, forbidden, conflict } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { createListing, linkUpgradeListing } from "@/lib/domain/missions";
import { CATEGORY_BY_SLUG, CATALOG_BY_KEY } from "@/lib/catalog";

export const zStrategy = z.enum(["quick", "max_price", "balanced", "deadline", "fixed"]);
const zInch = z.number().min(1).max(108);
export const ListingBody = z.object({
  title: zText(120).min(3, "Give it a title"), description: zText(4000).default(""), category: z.string().refine((c) => !!CATEGORY_BY_SLUG[c], "Choose a category"),
  subcategory: zText(60).nullish(), brand: zText(60).nullish(), model: zText(80).nullish(), productKey: z.string().max(60).nullish(), specs: z.record(z.string().max(40), z.union([z.string().max(120), z.number()])).default({}),
  condition: z.enum(["new", "like_new", "good", "fair", "poor"]), conditionNotes: zText(500).nullish(), defects: z.array(zText(200).min(1)).max(20).default([]), accessories: z.array(zText(80).min(1)).max(20).default([]),
  priceCents: zMoneyCents, minNetCents: zMoneyCents, ships: z.boolean().default(true), localPickup: z.boolean().default(true),
  shippingPayer: z.enum(["buyer", "seller", "split"]).default("buyer"), acceptsReturns: z.boolean().default(true), handlingDays: z.number().int().min(0).max(14).default(2),
  strategy: zStrategy.default("balanced"), deadlineAt: z.string().datetime().nullish(), autoSell: z.boolean().default(false),
  allowAutoReduce: z.boolean().default(false), autoReduce: z.object({ every_hours: z.number().int().min(12).max(24 * 60), step_pct: z.number().min(1).max(25) }).nullish(), maxReductionPct: z.number().int().min(1).max(90).default(20),
  allowShippingNegotiation: z.boolean().default(false), comparableRequiresApproval: z.boolean().default(false),
  itemId: z.string().uuid().nullish(), missionId: z.string().uuid().nullish(), publishAfterReplacement: z.boolean().default(false), serial: zText(60).nullish(), confirmDuplicate: z.boolean().default(false),
  media: z.array(z.object({ storagePath: z.string().max(300), kind: z.enum(["image", "video"]).default("image") })).max(12).default([]), weightOz: z.number().int().min(1).max(2400).nullish(), box: z.tuple([zInch, zInch, zInch]).nullish(), publish: z.boolean().default(true),
  faq: z.array(z.object({ q: zText(200), a: zText(500) })).max(20).default([]),
}).refine((b) => b.ships || b.localPickup, { message: "Offer shipping, local pickup, or both", path: ["ships"] })
  .refine((b) => b.strategy !== "deadline" || (b.deadlineAt && new Date(b.deadlineAt) > new Date()), { message: "Choose the date you need it sold by", path: ["deadlineAt"] });

/** Listings come from a signed-in person filling in the form. No agent, ours or anyone else's, can create one. */
export const POST = route({ auth: "user", idempotent: true, body: ListingBody }, async ({ userId, body }) => {
  for (const m of body.media) if (!m.storagePath.startsWith(`${userId}/`)) throw forbidden("Media must be uploaded by you");
  if (body.itemId) {
    const { data: live } = await db().from("listings").select("id").eq("item_id", body.itemId).in("status", ["active", "reserved", "draft"]).limit(1);
    if (live?.length) throw conflict("This item already has a listing.", "already_listed");
  }
  let upgradeId: string | null = null;
  if (body.missionId) {
    const { data: m } = await db().from("missions").select("id, params, status").eq("id", body.missionId).eq("user_id", userId).eq("kind", "upgrade").maybeSingle();
    if (m && !["COMPLETED", "CANCELED"].includes(m.status)) upgradeId = m.id;
  }
  const wait = !!upgradeId && body.publishAfterReplacement;
  const product = body.productKey ? CATALOG_BY_KEY[body.productKey] : undefined;
  const { listing, mission, itemId } = await createListing(userId, {
    ...body, productKey: product?.key ?? null, disclosures: body.defects, tags: [body.brand?.toLowerCase(), body.category].filter(Boolean) as string[],
    publish: body.publish && !wait, publishAfterMission: wait ? upgradeId : null, parentMissionId: upgradeId,
  });
  if (upgradeId) await linkUpgradeListing(userId, upgradeId, listing.id);
  return { listingId: listing.id, missionId: mission.id, itemId, status: listing.status };
});
