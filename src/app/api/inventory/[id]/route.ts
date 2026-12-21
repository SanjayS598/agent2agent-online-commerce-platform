import { z } from "zod";
import { route, zText, zCents, notFound, bad } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { estimateValue } from "@/lib/domain/pricing";
import { emit } from "@/lib/domain/events";

export const PATCH = route({
  auth: "user_or_key", scope: "listings:write",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("update"), title: zText(120).min(2).optional(), condition: z.enum(["new", "like_new", "good", "fair", "poor"]).optional(), conditionNotes: zText(500).nullish(), specs: z.record(z.string().max(40), z.union([z.string().max(120), z.number()])).optional() }),
    z.object({ action: z.literal("visibility"), visibility: z.enum(["private", "discoverable"]), attractiveOfferCents: zCents.nullish() }),
    z.object({ action: z.literal("estimate") }),
    z.object({ action: z.literal("archive") }),
  ]),
}, async ({ userId, params, body }) => {
  const { data: item } = await db().from("inventory_items").select("*").eq("id", params.id).maybeSingle();
  if (!item || item.user_id !== userId) throw notFound("Item");
  switch (body.action) {
    case "update":
      await db().from("inventory_items").update({ ...(body.title ? { title: body.title } : {}), ...(body.condition ? { condition: body.condition } : {}), ...(body.conditionNotes !== undefined ? { condition_notes: body.conditionNotes } : {}), ...(body.specs ? { specs: { ...item.specs, ...body.specs } } : {}) }).eq("id", item.id);
      return { ok: true };
    case "visibility":
      if (item.visibility === "listed") throw bad("This item is listed. Withdraw the listing to change its visibility.");
      await db().from("inventory_items").update({ visibility: body.visibility, attractive_offer_cents: body.attractiveOfferCents ?? null }).eq("id", item.id);
      // Becoming discoverable lets matching buyers' demand reach the owner (never the other way round without consent).
      if (body.visibility === "discoverable") await emit("opportunities.scan", {}, { dedupeKey: `opps:${Math.floor(Date.now() / 60000)}` });
      return { ok: true };
    case "estimate": {
      const est = await estimateValue(item.product_key, item.condition);
      await db().from("inventory_items").update({ estimated_value_cents: est.cents, estimate_confidence: est.confidence, estimate_updated_at: new Date().toISOString() }).eq("id", item.id);
      return { estimate: est };
    }
    case "archive":
      if (item.visibility === "listed") throw bad("Withdraw the listing before archiving this item.");
      await db().from("inventory_items").update({ archived_at: new Date().toISOString() }).eq("id", item.id);
      return { ok: true };
  }
});
