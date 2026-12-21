import "server-only";
import Stripe from "stripe";
import { serverEnv, publicEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";

/** Live-provider onboarding (Stripe test mode when STRIPE_SECRET_KEY is a test key). Card data never touches our servers. */
const stripe = () => new Stripe(serverEnv.stripeSecretKey!);
export const stripeEnabled = () => !!serverEnv.stripeSecretKey;

async function customerFor(userId: string, email: string | null) {
  const { data } = await db().from("payment_methods").select("provider_customer_ref").eq("user_id", userId).not("provider_customer_ref", "is", null).limit(1).maybeSingle();
  if (data?.provider_customer_ref) return data.provider_customer_ref as string;
  const c = await stripe().customers.create({ email: email ?? undefined, metadata: { user_id: userId } }, { idempotencyKey: `cust:${userId}` });
  return c.id;
}

export async function createSetupIntent(userId: string, email: string | null) {
  const customer = await customerFor(userId, email);
  const si = await stripe().setupIntents.create({ customer, usage: "off_session", automatic_payment_methods: { enabled: true }, metadata: { user_id: userId } });
  return { clientSecret: si.client_secret, customer };
}

export async function attachPaymentMethod(userId: string, setupIntentId: string) {
  const si = await stripe().setupIntents.retrieve(setupIntentId, { expand: ["payment_method"] });
  if (si.metadata?.user_id !== userId || si.status !== "succeeded") throw Object.assign(new Error("Setup not completed"), { status: 400 });
  const pm = si.payment_method as Stripe.PaymentMethod;
  return { provider_ref: pm.id, provider_customer_ref: String(si.customer), brand: pm.card?.brand ?? pm.type, last4: pm.card?.last4 ?? pm.us_bank_account?.last4 ?? null, exp_month: pm.card?.exp_month ?? null, exp_year: pm.card?.exp_year ?? null, kind: pm.type === "us_bank_account" ? "bank_account" : "card" };
}

export async function payoutOnboardingLink(userId: string, email: string | null) {
  const { data } = await db().from("payout_accounts").select("provider_account_ref").eq("user_id", userId).eq("provider", "stripe").limit(1).maybeSingle();
  const accountId = data?.provider_account_ref ?? (await stripe().accounts.create({ type: "express", email: email ?? undefined, capabilities: { transfers: { requested: true } }, metadata: { user_id: userId } }, { idempotencyKey: `acct:${userId}` })).id;
  if (!data) await db().from("payout_accounts").insert({ user_id: userId, provider: "stripe", provider_account_ref: accountId, status: "pending", is_default: true, is_sandbox: serverEnv.stripeSecretKey!.startsWith("sk_test") });
  const link = await stripe().accountLinks.create({ account: accountId, type: "account_onboarding", refresh_url: `${publicEnv.appUrl}/wallet?payout=refresh`, return_url: `${publicEnv.appUrl}/wallet?payout=done` });
  return link.url;
}
