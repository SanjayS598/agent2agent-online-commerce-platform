import "server-only";
import Stripe from "stripe";
import { serverEnv, publicEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { type Interval, proPrice } from "@/lib/domain/plans";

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

export async function detachPaymentMethod(ref: string) {
  await stripe().paymentMethods.detach(ref).catch((e: Stripe.errors.StripeError) => { if (e.code !== "resource_missing") throw e; });
}

export const proPriceId = (i: Interval, ownAi: boolean) => ownAi
  ? (i === "year" ? serverEnv.stripeProOwnAiYearPriceId : serverEnv.stripeProOwnAiPriceId)
  : (i === "year" ? serverEnv.stripeProYearPriceId : serverEnv.stripeProPriceId);
/** What can be bought right now. The sandbox sells everything; Stripe needs a price set up for each. */
export const proOffers = () => [false, true].flatMap((own) => (["month", "year"] as const).filter((i) => !stripeEnabled() || !!proPriceId(i, own)).map((interval) => ({ interval, own, cents: proPrice(interval, own) })));
/** Moves a subscription to the price for whose AI it runs on, from its next renewal. Returns the interval if it changed. */
export async function setProPrice(ref: string, ownAi: boolean): Promise<Interval | null> {
  const item = (await stripe().subscriptions.retrieve(ref)).items.data[0], every = item?.price.recurring?.interval;
  const interval: Interval | null = every === "month" ? "month" : every === "year" ? "year" : null;
  if (!interval) return null;
  const want = proPriceId(interval, ownAi);
  // Only ever swaps one of our own prices for its counterpart. Anything set by hand in Stripe is left alone.
  if (!want || item.price.id !== proPriceId(interval, !ownAi) || want === item.price.id) return null;
  await stripe().subscriptions.update(ref, { items: [{ id: item.id, price: want }], proration_behavior: "none" });
  return interval;
}

/** Amidly Pro through Stripe Checkout. The plan changes only when Stripe's signed webhook confirms it. */
export async function proCheckout(userId: string, email: string | null, priceId: string, trialEnds: Date | null = null) {
  // Someone who pays early keeps the rest of their trial. Stripe needs the end to be at least 48 hours away.
  const later = trialEnds && trialEnds.getTime() > Date.now() + 49 * 3600e3 ? Math.floor(trialEnds.getTime() / 1000) : null;
  const s = await stripe().checkout.sessions.create({
    mode: "subscription", customer: await customerFor(userId, email), line_items: [{ price: priceId, quantity: 1 }], client_reference_id: userId,
    subscription_data: { metadata: { user_id: userId }, ...(later ? { trial_end: later } : {}) }, success_url: `${publicEnv.appUrl}/pro?done=1`, cancel_url: `${publicEnv.appUrl}/pro`,
  });
  return s.url;
}
export async function setCancelAtPeriodEnd(ref: string, cancel: boolean) { await stripe().subscriptions.update(ref, { cancel_at_period_end: cancel }); }
/** The API version decides whether the period sits on the subscription or on its items. */
export function periodEnd(sub: Stripe.Subscription) {
  const end = (sub as unknown as { current_period_end?: number }).current_period_end ?? sub.items.data[0]?.current_period_end;
  return end ? new Date(end * 1000).toISOString() : null;
}
