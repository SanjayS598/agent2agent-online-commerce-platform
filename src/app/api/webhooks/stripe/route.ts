import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { serverEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { applyPayment, onChargeback, releaseHeldPayouts } from "@/lib/domain/transactions";
import { setSubscription } from "@/lib/domain/plans";
import { emit } from "@/lib/domain/events";
import { syncFloorsFor } from "@/lib/domain/selling";
import { periodEnd } from "@/lib/payments/stripe-setup";
import type { Transaction } from "@/lib/domain/types";

/** Stripe webhook: signature-verified, idempotent (event ids stored), and safe to replay. */
export async function POST(req: NextRequest) {
  const secret = serverEnv.stripeWebhookSecret;
  if (!secret || !serverEnv.stripeSecretKey) return NextResponse.json({ error: "not configured" }, { status: 404 });
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = new Stripe(serverEnv.stripeSecretKey).webhooks.constructEvent(raw, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  const { error: dup } = await db().from("webhook_events").insert({ id: event.id, provider: "stripe", type: event.type, payload: event as unknown as object });
  if (dup?.code === "23505") return NextResponse.json({ ok: true, duplicate: true });
  try {
    if (event.type.startsWith("payment_intent.") && ["payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.processing"].includes(event.type)) {
      const pi = event.data.object as Stripe.PaymentIntent;
      const { data: pay } = await db().from("payments").select("id, transaction_id, status, attempt").eq("provider_ref", pi.id).maybeSingle();
      // A payment we haven't recorded a reference for yet is settled by processPayment, which retries with the same key.
      if (pay && !["succeeded", "refunded"].includes(pay.status)) {
        const tx = (await db().from("transactions").select("*").eq("id", pay.transaction_id).single()).data as Transaction;
        await applyPayment(tx, pay, {
          status: event.type === "payment_intent.succeeded" ? "succeeded" : event.type === "payment_intent.processing" ? "processing" : "failed", providerRef: pi.id,
          chargeRef: typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id ?? null, failureReason: pi.last_payment_error?.message,
        });
      }
    } else if (event.type === "charge.dispute.created" || event.type === "charge.dispute.closed") {
      const d = event.data.object as Stripe.Dispute;
      const ref = typeof d.payment_intent === "string" ? d.payment_intent : d.payment_intent?.id;
      if (ref) await onChargeback(ref, d.id, event.type === "charge.dispute.created" ? "opened" : d.status === "won" || d.status === "warning_closed" ? "won" : "lost");
    } else if (event.type.startsWith("customer.subscription.")) {
      const sub = event.data.object as Stripe.Subscription;
      const userId = sub.metadata.user_id;
      if (userId) {
        const live = event.type !== "customer.subscription.deleted" && ["active", "trialing", "past_due"].includes(sub.status);
        await setSubscription(userId, { plan: live ? "pro" : "free", status: sub.status === "past_due" ? "past_due" : "active", provider: "stripe", provider_ref: sub.id, provider_customer_ref: String(sub.customer), current_period_end: live ? periodEnd(sub) : null, cancel_at_period_end: live && sub.cancel_at_period_end });
        await syncFloorsFor(userId);
        // They may have switched AI while the checkout was open.
        if (event.type === "customer.subscription.created") await emit("plan.reprice", { user_id: userId });
      }
    } else if (event.type === "account.updated") {
      const a = event.data.object as Stripe.Account;
      await db().from("payout_accounts").update({ status: a.payouts_enabled ? "active" : a.requirements?.disabled_reason ? "restricted" : "pending" }).eq("provider_account_ref", a.id);
      if (a.payouts_enabled) {
        const { data: owner } = await db().from("payout_accounts").select("user_id").eq("provider_account_ref", a.id).maybeSingle();
        if (owner) await releaseHeldPayouts(owner.user_id);
      }
    }
    await db().from("webhook_events").update({ processed_at: new Date().toISOString() }).eq("id", event.id);
  } catch (e) {
    log.error("stripe webhook handler failed", { id: event.id, type: event.type, error: String(e) });
    await db().from("webhook_events").delete().eq("id", event.id); // allow Stripe's retry to reprocess
    return NextResponse.json({ error: "handler failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
