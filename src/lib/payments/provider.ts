import "server-only";
import Stripe from "stripe";
import { randomBytes } from "node:crypto";
import { serverEnv } from "@/lib/env";

export type ChargeStatus = "succeeded" | "requires_action" | "failed";
export interface ChargeInput {
  amountCents: number; applicationFeeCents: number; currency: string; idempotencyKey: string;
  paymentMethodRef: string; customerRef?: string | null; testBehavior?: string | null;
  destinationAccountRef?: string | null; description: string; metadata: Record<string, string>;
}
export interface ChargeResult { status: ChargeStatus; providerRef: string; failureReason?: string; clientSecret?: string }

export interface PaymentProvider {
  id: string;
  sandbox: boolean;
  charge(i: ChargeInput): Promise<ChargeResult>;
  confirmAuthentication(providerRef: string, outcome?: "approve" | "fail"): Promise<ChargeResult>;
  refund(providerRef: string, amountCents: number, idempotencyKey: string): Promise<{ ok: boolean; providerRef: string }>;
  payout(i: { amountCents: number; accountRef: string; idempotencyKey: string; transferGroup: string }): Promise<{ status: "paid" | "scheduled" | "failed"; providerRef: string }>;
}

/**
 * Sandbox payments: deterministic simulation of a card network. Test payment
 * methods carry a `test_behavior` that mirrors Stripe's test cards:
 * success | requires_auth | decline | insufficient_funds. No real money moves.
 */
const sandboxAuth = new Map<string, number>();
export const sandboxPayments: PaymentProvider = {
  id: "sandbox",
  sandbox: true,
  async charge(i) {
    const ref = `sbx_pi_${randomBytes(8).toString("hex")}`;
    switch (i.testBehavior) {
      case "decline": return { status: "failed", providerRef: ref, failureReason: "Your card was declined (sandbox)." };
      case "insufficient_funds": return { status: "failed", providerRef: ref, failureReason: "Insufficient funds (sandbox)." };
      case "requires_auth": sandboxAuth.set(ref, i.amountCents); return { status: "requires_action", providerRef: ref };
      default: return { status: "succeeded", providerRef: ref };
    }
  },
  async confirmAuthentication(ref, outcome = "approve") {
    return outcome === "approve" ? { status: "succeeded", providerRef: ref } : { status: "failed", providerRef: ref, failureReason: "Authentication failed (sandbox)." };
  },
  async refund(ref) { return { ok: true, providerRef: `sbx_re_${ref.slice(-8)}` }; },
  async payout(i) { return { status: "paid", providerRef: `sbx_po_${i.idempotencyKey.slice(-10)}` }; },
};

/** Stripe Connect (destination charges) — used when STRIPE_SECRET_KEY is configured. */
function stripeProvider(key: string): PaymentProvider {
  const stripe = new Stripe(key);
  const map = (pi: Stripe.PaymentIntent): ChargeResult => ({
    status: pi.status === "succeeded" ? "succeeded" : pi.status === "requires_action" ? "requires_action" : pi.status === "processing" ? "succeeded" : "failed",
    providerRef: pi.id,
    clientSecret: pi.client_secret ?? undefined,
    failureReason: pi.last_payment_error?.message,
  });
  return {
    id: "stripe",
    sandbox: key.startsWith("sk_test"),
    async charge(i) {
      try {
        const pi = await stripe.paymentIntents.create({
          amount: i.amountCents, currency: i.currency.toLowerCase(), customer: i.customerRef ?? undefined, payment_method: i.paymentMethodRef,
          off_session: true, confirm: true, description: i.description, metadata: i.metadata,
          ...(i.destinationAccountRef ? { application_fee_amount: i.applicationFeeCents, transfer_data: { destination: i.destinationAccountRef } } : {}),
        }, { idempotencyKey: i.idempotencyKey });
        return map(pi);
      } catch (e) {
        const err = e as Stripe.errors.StripeError;
        if (err.code === "authentication_required" && err.payment_intent) return { status: "requires_action", providerRef: err.payment_intent.id, clientSecret: err.payment_intent.client_secret ?? undefined };
        return { status: "failed", providerRef: err.payment_intent?.id ?? "", failureReason: err.message };
      }
    },
    async confirmAuthentication(ref) { return map(await stripe.paymentIntents.retrieve(ref)); },
    async refund(ref, amountCents, idempotencyKey) {
      const r = await stripe.refunds.create({ payment_intent: ref, amount: amountCents, reverse_transfer: true, refund_application_fee: true }, { idempotencyKey });
      return { ok: r.status !== "failed", providerRef: r.id };
    },
    async payout(i) {
      // Destination charges already route funds to the connected account; Stripe pays out on its schedule.
      return { status: "scheduled", providerRef: `${i.accountRef}:${i.transferGroup}` };
    },
  };
}

export function paymentProvider(): PaymentProvider {
  const key = serverEnv.stripeSecretKey;
  return key ? stripeProvider(key) : sandboxPayments;
}
