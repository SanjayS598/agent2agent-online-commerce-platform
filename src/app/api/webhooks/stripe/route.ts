import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { serverEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { cancelTransaction, onPaymentSucceeded } from "@/lib/domain/transactions";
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
    if (event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed") {
      const pi = event.data.object as Stripe.PaymentIntent;
      const { data: pay } = await db().from("payments").select("id, transaction_id, status").eq("provider_ref", pi.id).maybeSingle();
      if (pay) {
        const tx = (await db().from("transactions").select("*").eq("id", pay.transaction_id).single()).data as Transaction;
        if (event.type === "payment_intent.succeeded" && pay.status !== "succeeded") {
          await db().from("payments").update({ status: "succeeded" }).eq("id", pay.id);
          if (["PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"].includes(tx.status)) await onPaymentSucceeded(tx);
        } else if (event.type === "payment_intent.payment_failed") {
          await db().from("payments").update({ status: "failed", failure_reason: pi.last_payment_error?.message ?? "failed" }).eq("id", pay.id);
          await cancelTransaction(tx.id, pi.last_payment_error?.message ?? "Payment failed.");
        }
      }
    } else if (event.type === "account.updated") {
      const a = event.data.object as Stripe.Account;
      await db().from("payout_accounts").update({ status: a.payouts_enabled ? "active" : a.requirements?.disabled_reason ? "restricted" : "pending" }).eq("provider_account_ref", a.id);
    }
    await db().from("webhook_events").update({ processed_at: new Date().toISOString() }).eq("id", event.id);
  } catch (e) {
    log.error("stripe webhook handler failed", { id: event.id, type: event.type, error: String(e) });
    await db().from("webhook_events").delete().eq("id", event.id); // allow Stripe's retry to reprocess
    return NextResponse.json({ error: "handler failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
