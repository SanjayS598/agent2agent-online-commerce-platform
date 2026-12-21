import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
export { POST } from "../../inventory/route";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("inventory_items").select("id, title, brand, product_key, category, condition, visibility, estimated_value_cents, estimate_confidence, attractive_offer_cents, created_at").eq("user_id", userId).is("archived_at", null).order("created_at", { ascending: false });
  return { items: data ?? [] };
});
