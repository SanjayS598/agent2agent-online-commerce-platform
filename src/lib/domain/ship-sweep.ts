import "server-only";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { log } from "@/lib/log";
import { shippingProvider } from "@/lib/shipping/provider";
import { notify } from "./activity";
import { sellerOwes } from "./shipping";
import { applyTracking, cancelTransaction, refundBuyer, settlePostage, shipBy } from "./transactions";
import { flagRisk } from "./trust";
import { resumeBuyerMission } from "./negotiation/engine";
import type { Transaction } from "./types";

/** Days after the seller's own handling time before an unsent order is refunded. */
export const SHIP_GRACE_DAYS = 5;
const RETURN_LABEL_DAYS = 14;
const DAY = 864e5;
export function shipDeadline(paidAt: string, handlingDays: number, now: number): "fine" | "late" | "refund" {
  const due = new Date(paidAt).getTime() + handlingDays * DAY;
  return now > due + SHIP_GRACE_DAYS * DAY ? "refund" : now > due ? "late" : "fine";
}

type ShipRow = { id: string; status: string; is_simulated: boolean; reminded_at: string | null; shipping_labels: { provider_ref: string; kind: string }[] };
const outbound = (s: ShipRow | null) => s?.shipping_labels?.find((l) => l.kind === "outbound")?.provider_ref ?? null;

/** Hourly: chases sellers who haven't shipped, refunds buyers they've left waiting, and catches missed tracking updates. */
export async function sweepShipping(now = Date.now()) {
  const each = async <T extends { id: string }>(rows: T[] | null, f: (r: T) => Promise<unknown>) => { for (const r of rows ?? []) try { await f(r); } catch (e) { log.error("shipping sweep", { id: r.id, error: (e as Error).message }); } };

  const { data: waiting } = await db().from("transactions").select("*, listings(handling_days), shipments(id, status, is_simulated, reminded_at, shipping_labels(provider_ref, kind))").eq("status", "AWAITING_FULFILLMENT").eq("delivery_method", "ship").lt("paid_at", new Date(now - 12 * 3600e3).toISOString()).order("paid_at").limit(200);
  await each(waiting as (Transaction & { listings: { handling_days: number }; shipments: ShipRow | ShipRow[] | null })[] | null, async ({ listings, shipments, ...rest }) => {
    const tx = rest as Transaction, s = Array.isArray(shipments) ? shipments[0] ?? null : shipments, state = shipDeadline(tx.paid_at!, listings.handling_days, now);
    if (state === "fine") return;
    const ref = outbound(s);
    if (ref && !s!.is_simulated) {
      const at = await shippingProvider().track(ref);
      if (at && at !== "label_created") return applyTracking(tx.id, at);
    }
    if (state === "refund") return refundUnsent(tx);
    if (!s || s.reminded_at) return;
    await db().from("shipments").update({ reminded_at: new Date(now).toISOString() }).eq("id", s.id).is("reminded_at", null);
    const last = new Date(shipBy(tx, listings.handling_days).getTime() + SHIP_GRACE_DAYS * DAY).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    await notify({ userId: tx.seller_user_id, priority: "action", title: `Time to ship ${tx.item_title}`, body: `The carrier hasn't scanned it yet. If that hasn't happened by ${last}, the buyer is refunded.`, link: `/transactions/${tx.id}` });
    await notify({ userId: tx.buyer_user_id, priority: "info", title: `${tx.item_title} is running late`, body: `We've reminded the seller. You're refunded in full if it isn't sent by ${last}.`, link: `/transactions/${tx.id}` });
  });

  // Webhooks get lost. Anything on the road that's gone quiet for a day is asked about directly.
  const { data: quiet } = await db().from("shipments").select("id, transaction_id, status, shipping_labels(provider_ref, kind)").in("status", ["in_transit", "out_for_delivery", "exception"]).eq("is_simulated", false).lt("updated_at", new Date(now - DAY).toISOString()).limit(50);
  await each(quiet as (ShipRow & { transaction_id: string })[] | null, async (s) => {
    const ref = outbound(s), at = ref && (await shippingProvider().track(ref));
    if (at && at !== s.status && at !== "label_created") return applyTracking(s.transaction_id, at);
    await db().from("shipments").update({ status: s.status }).eq("id", s.id); // looked at today
  });

  const { data: unused } = await db().from("returns").select("id, return_label_id, requested_by, transactions(id, item_title)").eq("status", "label_issued").lt("updated_at", new Date(now - RETURN_LABEL_DAYS * DAY).toISOString()).limit(50);
  await each(unused as unknown as { id: string; return_label_id: string; requested_by: string; transactions: { id: string; item_title: string } }[] | null, async (r) => {
    const { data: l } = await db().from("shipping_labels").select("provider_ref, is_test").eq("id", r.return_label_id).single();
    const at = l && !l.is_test ? await shippingProvider().track(l.provider_ref) : null;
    if (at && at !== "label_created") return void (await db().from("returns").update({ status: at === "delivered" ? "received" : "in_transit" }).eq("id", r.id));
    if (l) await shippingProvider().voidLabel(l.provider_ref);
    await db().from("returns").update({ status: "canceled" }).eq("id", r.id).eq("status", "label_issued");
    await notify({ userId: r.requested_by, priority: "important", title: "Your return label expired", body: `${r.transactions.item_title} wasn't sent back within ${RETURN_LABEL_DAYS} days.`, link: `/transactions/${r.transactions.id}` });
  });

  // Agreed, but the buyer never added an address or a card. The hold on the item is gone by now.
  const { data: stuck } = await db().from("transactions").select("id, payments(id)").eq("status", "PENDING_PAYMENT").lt("updated_at", new Date(now - 90 * 60e3).toISOString()).limit(50);
  await each(stuck as { id: string; payments: unknown[] }[] | null, async (t) => { if (!t.payments.length) await cancelTransaction(t.id, "The purchase wasn't finished in time. Nothing was charged."); });
}

async function refundUnsent(tx: Transaction) {
  if (!(await refundBuyer(tx, `unsent:${tx.id}`)).ok) throw new Error("refund failed");
  const upd = await db().from("transactions").update({ status: "REFUNDED", status_reason: "The seller didn't ship it in time." }).eq("id", tx.id).eq("status", "AWAITING_FULFILLMENT").select("id");
  if (!upd.data?.length) return;
  await settlePostage(tx, `unsent:${tx.id}`);
  await db().from("listings").update({ status: "withdrawn" }).eq("id", tx.listing_id).eq("status", "sold");
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Refunded ${usd(tx.total_cents)}`, body: `${tx.item_title} was never sent, so you got everything back.`, link: `/transactions/${tx.id}` });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Sale canceled: ${tx.item_title}`, body: "It wasn't sent in time, so the buyer was refunded. Don't use the label. List it again if you still want to sell it.", link: `/transactions/${tx.id}` });
  if (tx.buyer_mission_id) {
    await db().from("missions").update({ status: "SEARCHING" }).eq("id", tx.buyer_mission_id).eq("status", "EXECUTING");
    await resumeBuyerMission(tx.buyer_mission_id);
  }
}

/**
 * The carrier weighed or measured the box and charged more. The seller described it, so the seller pays: out of this
 * payout if it hasn't gone, otherwise from their card or the next one. If the amount isn't clear, a person looks.
 */
export async function onCarrierCorrection(r: { shipment_id?: string; tracking_code?: string }) {
  const q = db().from("shipping_labels").select("id, provider_ref, rate_cents, shipments(transactions(*))");
  const { data: l } = r.shipment_id ? await q.eq("provider_ref", r.shipment_id).maybeSingle() : r.tracking_code ? await q.eq("tracking_number", r.tracking_code).maybeSingle() : { data: null };
  if (!l) return void log.error("carrier correction for an unknown label", { shipment: r.shipment_id ?? null });
  const tx = (l.shipments as unknown as { transactions: Transaction }).transactions;
  const [charged, { data: before }, { data: po }] = await Promise.all([
    shippingProvider().charged(l.provider_ref).catch(() => null),
    db().from("ledger_entries").select("amount_cents").like("entry_key", `owed:correction:${l.id}:%`),
    db().from("payouts").select("status").eq("transaction_id", tx.id).maybeSingle(),
  ]);
  const extra = charged === null ? 0 : charged - l.rate_cents + (before ?? []).reduce((n, x) => n + Number(x.amount_cents), 0);
  if (extra <= 0) return flagRisk({ code: "carrier_correction", score: 3, detail: `The carrier corrected a label (${l.provider_ref}) but the amount isn't clear. Check it in EasyPost.`, userId: tx.seller_user_id, transactionId: tx.id });
  const unpaid = !["COMPLETED", "REFUNDED", "CANCELED"].includes(tx.status) || ["pending", "held", "failed"].includes(po?.status ?? "");
  await sellerOwes(tx, extra, `correction:${l.id}:${charged}`, { payoutWaiting: unpaid });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `The carrier charged ${usd(extra)} more`, body: `${tx.item_title} was heavier or bigger than you entered. ${unpaid ? "It comes out of your payout." : "We've taken it from your card, or it comes out of your next payout."}`, link: `/transactions/${tx.id}` });
}
