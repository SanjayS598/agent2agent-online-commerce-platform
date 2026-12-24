import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
export { POST } from "../../negotiations/route";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("negotiations").select("id, status, round, max_rounds, turn, last_buyer_cents, last_seller_cents, agreed_cents, listing_id, buyer_user_id, updated_at, listings(title)").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).order("updated_at", { ascending: false }).limit(50);
  return { negotiations: (data ?? []).map(({ buyer_user_id, ...n }) => ({ ...n, side: buyer_user_id === userId ? "buyer" : "seller" })) };
});
