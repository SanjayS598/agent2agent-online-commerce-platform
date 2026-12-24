import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
export { POST } from "../../../transactions/[id]/route";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId, params }) => {
  const { data: t } = await db().from("transactions").select("id, reference, status, status_reason, item_title, price_cents, shipping_cents, tax_cents, buyer_fee_cents, platform_fee_cents, total_cents, seller_net_cents, delivery_method, buyer_user_id, seller_user_id, created_at, paid_at, delivered_at, completed_at").eq("id", params.id).maybeSingle();
  if (!t || (t.buyer_user_id !== userId && t.seller_user_id !== userId)) throw notFound("Transaction");
  const { data: s } = await db().from("shipments").select("method, status, carrier, service, tracking_number, eta, events, pickup_location, pickup_at").eq("transaction_id", t.id).maybeSingle();
  const { buyer_user_id, seller_user_id: _s, ...pub } = t;
  return { transaction: { ...pub, role: buyer_user_id === userId ? "buyer" : "seller" }, shipment: s };
});
