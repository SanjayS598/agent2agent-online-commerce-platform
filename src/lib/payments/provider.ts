import "server-only";
import Stripe from "stripe";
import { createHash } from "node:crypto";
import { serverEnv } from "@/lib/env";

export type ChargeStatus = "succeeded" | "processing" | "requires_action" | "failed";
export interface ChargeInput {
  amountCents: number; currency: string; idempotencyKey: string; paymentMethodRef: string; customerRef?: string | null; testBehavior?: string | null;
  transferGroup: string; description: string; metadata: Record<string, string>;
}
export interface ChargeResult { status: ChargeStatus; providerRef: string; chargeRef?: string | null; failureReason?: string; clientSecret?: string }
export interface PayoutInput { amountCents: number; accountRef: string; idempotencyKey: string; transferGroup: string; chargeRef?: string | null }

/**
 * Settlement is identical in the sandbox and with Stripe: the platform collects the whole payment, holds it through
 * delivery and inspection, then sends the seller exactly their net proceeds. Tax, shipping and fees stay with the
 * platform, and a refund after payout takes the seller's share back separately.
 */
export interface PaymentProvider {
  id: "sandbox" | "stripe";
  sandbox: boolean;
  charge(i: ChargeInput): Promise<ChargeResult>;
  confirmAuthentication(providerRef: string, outcome?: "approve" | "fail"): Promise<ChargeResult>;
  refund(providerRef: string, amountCents: number, idempotencyKey: string): Promise<{ ok: boolean; providerRef: string }>;
  /** Moves the seller's net proceeds to their account. `in_transit` means it has left the platform but not reached the bank. */
  payout(i: PayoutInput): Promise<{ status: "paid" | "in_transit" | "failed"; providerRef: string }>;
  reversePayout(payoutRef: string, amountCents: number, idempotencyKey: string): Promise<{ ok: boolean; providerRef: string }>;
}

/**
 * Sandbox payments: a deterministic simulation of a card network. Test methods carry a `test_behavior` that mirrors
 * Stripe's test cards. References derive from the idempotency key, so a retried call returns the same result.
 */
const ref = (prefix: string, key: string) => `sbx_${prefix}_${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
export const sandboxPayments: PaymentProvider = {
  id: "sandbox",
  sandbox: true,
  async charge(i) {
    const providerRef = ref("pi", i.idempotencyKey), chargeRef = ref("ch", i.idempotencyKey);
    switch (i.testBehavior) {
      case "decline": return { status: "failed", providerRef, failureReason: "Your card was declined (sandbox)." };
      case "insufficient_funds": return { status: "failed", providerRef, failureReason: "Insufficient funds (sandbox)." };
      case "requires_auth": return { status: "requires_action", providerRef };
      default: return { status: "succeeded", providerRef, chargeRef };
    }
  },
  async confirmAuthentication(providerRef, outcome = "approve") {
    return outcome === "approve" ? { status: "succeeded", providerRef, chargeRef: ref("ch", providerRef) } : { status: "failed", providerRef, failureReason: "Authentication failed (sandbox)." };
  },
  async refund(_ref, _amount, key) { return { ok: true, providerRef: ref("re", key) }; },
  async payout(i) { return { status: "paid", providerRef: ref("po", i.idempotencyKey) }; },
  async reversePayout(_ref, _amount, key) { return { ok: true, providerRef: ref("rev", key) }; },
};

/** Stripe Connect, using separate charges and transfers. */
function stripeProvider(key: string): PaymentProvider {
  const stripe = new Stripe(key);
  const map = (pi: Stripe.PaymentIntent): ChargeResult => ({
    // Bank debits sit in `processing` for days: that is not paid, so nothing ships until the webhook says it settled.
    status: pi.status === "succeeded" ? "succeeded" : pi.status === "processing" ? "processing" : pi.status === "requires_action" ? "requires_action" : "failed",
    providerRef: pi.id, chargeRef: typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id ?? null,
    clientSecret: pi.client_secret ?? undefined, failureReason: pi.last_payment_error?.message,
  });
  return {
    id: "stripe",
    sandbox: key.startsWith("sk_test") || key.startsWith("rk_test"),
    async charge(i) {
      try {
        return map(await stripe.paymentIntents.create({
          amount: i.amountCents, currency: i.currency.toLowerCase(), customer: i.customerRef ?? undefined, payment_method: i.paymentMethodRef,
          off_session: true, confirm: true, description: i.description, metadata: i.metadata, transfer_group: i.transferGroup,
        }, { idempotencyKey: i.idempotencyKey }));
      } catch (e) {
        const err = e as Stripe.errors.StripeError;
        if (err.code === "authentication_required" && err.payment_intent) return { status: "requires_action", providerRef: err.payment_intent.id, clientSecret: err.payment_intent.client_secret ?? undefined };
        // Only a definite answer counts as a failure. After a timeout the charge may exist, so the caller retries with the same key.
        if (err.type === "StripeCardError" || err.type === "StripeInvalidRequestError") return { status: "failed", providerRef: err.payment_intent?.id ?? "", failureReason: err.message };
        throw e;
      }
    },
    async confirmAuthentication(r) { return map(await stripe.paymentIntents.retrieve(r)); },
    async refund(r, amountCents, idempotencyKey) {
      const res = await stripe.refunds.create({ payment_intent: r, amount: amountCents }, { idempotencyKey });
      return { ok: res.status !== "failed" && res.status !== "canceled", providerRef: res.id };
    },
    async payout(i) {
      const t = await stripe.transfers.create({ amount: i.amountCents, currency: "usd", destination: i.accountRef, transfer_group: i.transferGroup, ...(i.chargeRef ? { source_transaction: i.chargeRef } : {}) }, { idempotencyKey: i.idempotencyKey });
      return { status: "in_transit", providerRef: t.id };
    },
    async reversePayout(payoutRef, amountCents, idempotencyKey) {
      const r = await stripe.transfers.createReversal(payoutRef, { amount: amountCents }, { idempotencyKey });
      return { ok: true, providerRef: r.id };
    },
  };
}

export function paymentProvider(): PaymentProvider {
  const key = serverEnv.stripeSecretKey;
  return key ? stripeProvider(key) : sandboxPayments;
}
