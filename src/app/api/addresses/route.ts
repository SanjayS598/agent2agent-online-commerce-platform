import { route } from "@/lib/server/http";
import { db, must } from "@/lib/supabase/admin";
import { AddressBody, addressRow } from "@/lib/server/schemas";
import { emit } from "@/lib/domain/events";

export const POST = route({ body: AddressBody }, async ({ userId, body }) => {
  if (body.isDefault) await db().from("user_addresses").update({ is_default: false }).eq("user_id", userId).eq("kind", body.kind);
  const row = must(await db().from("user_addresses").insert(addressRow(userId, body), { defaultToNull: false }).select("id").single(), "address");
  // Resume any fulfillment that was waiting on this address.
  const { data: waiting } = await db().from("transactions").select("id, shipments!inner(status)").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).eq("status", "AWAITING_FULFILLMENT").eq("shipments.status", "pending");
  for (const t of waiting ?? []) await emit("fulfillment.start", { transaction_id: t.id }, { dedupeKey: `fulfill:${t.id}:${row.id}` });
  const { data: unpaid } = body.kind === "shipping" ? await db().from("transactions").select("id").eq("buyer_user_id", userId).eq("status", "PENDING_PAYMENT").eq("delivery_method", "ship") : { data: [] };
  for (const t of unpaid ?? []) await emit("payment.process", { transaction_id: t.id }, { dedupeKey: `pay:${t.id}:${row.id}` });
  return { addressId: row.id, resumed: (waiting?.length ?? 0) + (unpaid?.length ?? 0) };
});
