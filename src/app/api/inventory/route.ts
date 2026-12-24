import { z } from "zod";
import { route, zText, zCents, forbidden } from "@/lib/server/http";
import { db, must } from "@/lib/supabase/admin";
import { CATEGORY_BY_SLUG, CATALOG_BY_KEY, identifyProduct, guessCategory } from "@/lib/catalog";
import { estimateValue } from "@/lib/domain/pricing";
import { emit } from "@/lib/domain/events";
import { logActivity } from "@/lib/domain/activity";

export const POST = route({
  auth: "user_or_key", scope: "listings:write",
  body: z.object({
    title: zText(120).min(2), category: z.string().optional(), productKey: z.string().max(60).nullish(), condition: z.enum(["new", "like_new", "good", "fair", "poor"]).default("good"),
    specs: z.record(z.string().max(40), z.union([z.string().max(120), z.number()])).default({}), purchasePriceCents: zCents.nullish(), purchasedAt: z.string().date().nullish(),
    visibility: z.enum(["private", "discoverable"]).default("private"), attractiveOfferCents: zCents.nullish(), neverSell: z.boolean().default(false), brand: zText(60).nullish(), subcategory: zText(60).nullish(), media: z.array(z.object({ storagePath: z.string().max(300) })).max(12).default([]),
  }),
}, async ({ userId, body }) => {
  for (const m of body.media) if (!m.storagePath.startsWith(`${userId}/`)) throw forbidden("Media must be uploaded by you");
  const product = (body.productKey && CATALOG_BY_KEY[body.productKey]) || identifyProduct(body.title)?.product;
  const category: string = (body.category && CATEGORY_BY_SLUG[body.category] ? body.category : product?.category ?? guessCategory(body.title)) ?? "other";
  const est = await estimateValue(product?.key ?? null, body.condition);
  const item = must(await db().from("inventory_items").insert({
    user_id: userId, title: body.title, brand: body.brand || product?.brand || null, subcategory: body.subcategory ?? null, never_sell: body.neverSell, product_key: product?.key ?? null, category, specs: { ...(product?.specs ?? {}), ...body.specs },
    condition: body.condition, purchase_price_cents: body.purchasePriceCents ?? null, purchased_at: body.purchasedAt ?? null, visibility: body.neverSell ? "private" : body.visibility,
    attractive_offer_cents: body.attractiveOfferCents ?? null, estimated_value_cents: est.cents, estimate_confidence: est.confidence, estimate_updated_at: new Date().toISOString(),
    weight_oz: CATEGORY_BY_SLUG[category]?.defaultWeightOz ?? null,
  }).select("id").single(), "item");
  for (const [i, m] of body.media.entries()) await db().from("inventory_media").insert({ item_id: item.id, user_id: userId, storage_path: m.storagePath, position: i });
  if (body.visibility === "discoverable" && !body.neverSell) await emit("inventory.match", { item_id: item.id }, { dedupeKey: `item:${item.id}` });
  await logActivity({ userId, type: "inventory.added", title: `Added ${body.title} to inventory`, detail: est.cents ? `Estimated value ${(est.cents / 100).toFixed(0)} USD (${est.confidence} confidence)` : "Not enough market data for an estimate yet.", refs: { item_id: item.id } });
  return { itemId: item.id, estimate: est };
});
