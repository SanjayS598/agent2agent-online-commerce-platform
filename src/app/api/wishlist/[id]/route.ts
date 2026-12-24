import { z } from "zod";
import { route, zMoneyCents, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { convertToMission } from "@/lib/domain/wishlist";

export const PATCH = route({
  auth: "user_or_key", scope: "missions:write",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("target"), targetCents: zMoneyCents.nullable() }), z.object({ action: z.literal("remove") }), z.object({ action: z.literal("convert"), maxTotalCents: zMoneyCents }),
  ]),
}, async ({ userId, params, body }) => {
  if (body.action === "convert") return { missionId: await convertToMission(userId, params.id, body.maxTotalCents) };
  const { data } = await db().from("wishlist_items").update(body.action === "remove" ? { status: "archived" } : { target_cents: body.targetCents }).eq("id", params.id).eq("user_id", userId).select("id");
  if (!data?.length) throw notFound("Wishlist item");
  return { ok: true };
});
