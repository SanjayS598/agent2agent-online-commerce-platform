import { z } from "zod";
import { route, zMoneyCents, zText } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { addToWishlist } from "@/lib/domain/wishlist";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("wishlist_items").select("id, title, listing_id, product_key, category, min_condition, target_cents, last_price_cents, last_value_cents, last_alert, last_alert_at, created_at").eq("user_id", userId).eq("status", "watching").order("created_at", { ascending: false });
  return { wishlist: data ?? [] };
});
export const POST = route({
  auth: "user_or_key", scope: "missions:write",
  body: z.object({ listingId: z.string().uuid().nullish(), title: zText(120).optional(), targetCents: zMoneyCents.nullish(), minCondition: z.enum(["new", "like_new", "good", "fair", "poor"]).optional() }),
}, async ({ userId, body }) => ({ id: await addToWishlist(userId, body) }));
