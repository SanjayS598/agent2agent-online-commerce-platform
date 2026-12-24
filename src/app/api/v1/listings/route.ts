import { route, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

/** Your own listings, with public details only. */
export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("listings").select("id, title, category, condition, price_cents, status, published_at, created_at").eq("seller_user_id", userId).order("created_at", { ascending: false }).limit(100);
  return { listings: data ?? [] };
});
export const POST = route({ auth: "user_or_key", scope: "listings:write" }, async () => {
  throw forbidden("Listings are written and published by their owner in the app. Add the item with POST /api/v1/inventory and the owner can list it from there.");
});
