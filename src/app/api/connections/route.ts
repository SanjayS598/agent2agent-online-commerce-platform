import { z } from "zod";
import { bad, route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { MARKETPLACE_IDS } from "@/lib/marketplaces/catalog";
import { disconnectEbay } from "@/lib/domain/postings";

/** Which other marketplaces a member uses. eBay's own connection starts at /auth/ebay. */
export const POST = route({
  auth: "user", rate: [40, 300],
  body: z.discriminatedUnion("action", [z.object({ action: z.literal("use"), marketplace: z.enum(MARKETPLACE_IDS), on: z.boolean() }), z.object({ action: z.literal("disconnect_ebay") })]),
}, async ({ userId, body }) => {
  if (body.action === "disconnect_ebay") { await disconnectEbay(userId); return { ok: true }; }
  const mine = db().from("marketplace_connections");
  const { error } = body.on
    ? await mine.upsert({ user_id: userId, marketplace: body.marketplace, status: "assisted" }, { onConflict: "user_id,marketplace", ignoreDuplicates: true })
    : await mine.delete().eq("user_id", userId).eq("marketplace", body.marketplace).eq("status", "assisted");
  if (error) throw bad("Couldn't save that. Try again.");
  return { ok: true };
});
