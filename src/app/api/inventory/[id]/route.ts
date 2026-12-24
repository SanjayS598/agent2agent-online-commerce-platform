import { z } from "zod";
import { route, zText, zCents, notFound, bad, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { estimateValue } from "@/lib/domain/pricing";
import { logActivity } from "@/lib/domain/activity";
import { emit } from "@/lib/domain/events";

export const PATCH = route({
  auth: "user_or_key", scope: "listings:write",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("update"), title: zText(120).min(2).optional(), condition: z.enum(["new", "like_new", "good", "fair", "poor"]).optional(), conditionNotes: zText(500).nullish(), specs: z.record(z.string().max(40), z.union([z.string().max(120), z.number()])).optional(), purchasePriceCents: zCents.nullish(), purchasedAt: z.string().date().nullish() }),
    z.object({ action: z.literal("visibility"), visibility: z.enum(["private", "discoverable"]), attractiveOfferCents: zCents.nullish() }),
    z.object({ action: z.literal("estimate") }),
    z.object({ action: z.literal("never_sell"), on: z.boolean() }),
    z.object({ action: z.literal("dispose"), as: z.enum(["sold", "donated", "discarded"]) }),
    z.object({ action: z.literal("photos"), add: z.array(z.string().max(300)).max(12) }),
    z.object({ action: z.literal("archive") }),
  ]),
}, async ({ userId, params, body }) => {
  const { data: item } = await db().from("inventory_items").select("*").eq("id", params.id).maybeSingle();
  if (!item || item.user_id !== userId) throw notFound("Item");
  switch (body.action) {
    case "update":
      await db().from("inventory_items").update({ ...(body.title ? { title: body.title } : {}), ...(body.condition ? { condition: body.condition } : {}), ...(body.conditionNotes !== undefined ? { condition_notes: body.conditionNotes } : {}), ...(body.specs ? { specs: { ...item.specs, ...body.specs } } : {}), ...(body.purchasePriceCents !== undefined ? { purchase_price_cents: body.purchasePriceCents } : {}), ...(body.purchasedAt !== undefined ? { purchased_at: body.purchasedAt } : {}) }).eq("id", item.id);
      return { ok: true };
    case "visibility":
      if (item.visibility === "listed") throw bad("This item is listed. Withdraw the listing to change its visibility.");
      if (item.never_sell && body.visibility === "discoverable") throw bad("This item is marked never sell.");
      await db().from("inventory_items").update({ visibility: body.visibility, attractive_offer_cents: body.attractiveOfferCents ?? null }).eq("id", item.id);
      // Becoming discoverable lets matching buyers' demand reach the owner (never the other way round without consent).
      if (body.visibility === "discoverable") await emit("inventory.match", { item_id: item.id });
      return { ok: true };
    case "estimate": {
      const est = await estimateValue(item.product_key, item.condition);
      await db().from("inventory_items").update({ estimated_value_cents: est.cents, estimate_confidence: est.confidence, estimate_updated_at: new Date().toISOString() }).eq("id", item.id);
      return { estimate: est };
    }
    case "never_sell":
      if (body.on && item.visibility === "listed") throw bad("Withdraw the listing first.");
      await db().from("inventory_items").update({ never_sell: body.on, ...(body.on ? { visibility: "private" } : {}) }).eq("id", item.id);
      return { ok: true };
    case "dispose":
      if (item.visibility === "listed") throw bad("Withdraw the listing first.");
      await db().from("inventory_items").update({ disposition: body.as, disposed_at: new Date().toISOString(), archived_at: new Date().toISOString(), visibility: "private" }).eq("id", item.id);
      await logActivity({ userId, type: "inventory.disposed", title: `Marked ${item.title} as ${body.as}`, refs: { item_id: item.id } });
      return { ok: true };
    case "photos": {
      for (const p of body.add) if (!p.startsWith(`${userId}/`)) throw forbidden("Photos must be uploaded by you");
      const { count } = await db().from("inventory_media").select("id", { count: "exact", head: true }).eq("item_id", item.id);
      if (body.add.length) await db().from("inventory_media").insert(body.add.map((p, i) => ({ item_id: item.id, user_id: userId, storage_path: p, position: (count ?? 0) + i })));
      return { ok: true };
    }
    case "archive":
      if (item.visibility === "listed") throw bad("Withdraw the listing before archiving this item.");
      await db().from("inventory_items").update({ archived_at: new Date().toISOString() }).eq("id", item.id);
      return { ok: true };
  }
});
