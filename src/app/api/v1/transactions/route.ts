import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("transactions").select("id, reference, status, item_title, price_cents, shipping_cents, tax_cents, platform_fee_cents, total_cents, seller_net_cents, delivery_method, buyer_user_id, created_at, completed_at").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).order("created_at", { ascending: false }).limit(100);
  return { transactions: (data ?? []).map(({ buyer_user_id, ...t }) => ({ ...t, role: buyer_user_id === userId ? "buyer" : "seller" })) };
});
