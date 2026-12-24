import { z } from "zod";
import { route, notFound, bad, forbidden } from "@/lib/server/http";
import { db, must } from "@/lib/supabase/admin";
import { paymentProvider } from "@/lib/payments/provider";
import { logActivity } from "@/lib/domain/activity";
import { attachPaymentMethod, createSetupIntent, detachPaymentMethod, stripeEnabled } from "@/lib/payments/stripe-setup";

/** Sandbox test cards mirror Stripe's documented test-card behaviours. We never accept raw card numbers. */
const SANDBOX: Record<string, { brand: string; last4: string }> = {
  success: { brand: "Visa", last4: "4242" }, requires_auth: { brand: "Visa", last4: "3184" },
  decline: { brand: "Visa", last4: "0002" }, insufficient_funds: { brand: "Visa", last4: "9995" },
};

export const POST = route({
  rate: [15, 60],
  body: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("sandbox"), behavior: z.enum(["success", "requires_auth", "decline", "insufficient_funds"]), makeDefault: z.boolean().default(true) }),
    z.object({ kind: z.literal("stripe_setup") }),
    z.object({ kind: z.literal("stripe_attach"), setupIntentId: z.string().regex(/^seti_[A-Za-z0-9]+$/), makeDefault: z.boolean().default(true) }),
  ]),
}, async ({ user, userId, body, via }) => {
  if (via !== "session") throw forbidden();
  if (body.kind === "stripe_setup") { if (!stripeEnabled()) throw bad("Live card setup isn't configured; add a sandbox test card."); return createSetupIntent(userId, user!.email); }
  let row: Record<string, unknown>;
  if (body.kind === "sandbox") {
    if (stripeEnabled()) throw bad("Test cards aren't available while Stripe is connected.");
    const t = SANDBOX[body.behavior];
    row = { provider: "sandbox", provider_ref: `sbx_pm_${crypto.randomUUID().slice(0, 12)}`, kind: "card", brand: t.brand, last4: t.last4, exp_month: 12, exp_year: new Date().getFullYear() + 3, test_behavior: body.behavior, is_sandbox: true };
  } else {
    if (!stripeEnabled()) throw bad("Stripe isn't configured.");
    row = { provider: "stripe", ...(await attachPaymentMethod(userId, body.setupIntentId)), is_sandbox: paymentProvider().sandbox };
  }
  const { count } = await db().from("payment_methods").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "active");
  const makeDefault = body.makeDefault || !count;
  if (makeDefault) await db().from("payment_methods").update({ is_default: false }).eq("user_id", userId);
  const pm = must(await db().from("payment_methods").insert({ ...row, user_id: userId, is_default: makeDefault }).select("id, brand, last4").single(), "payment method");
  if (makeDefault) await db().from("agent_permissions").update({ default_payment_method_id: pm.id }).eq("user_id", userId);
  await logActivity({ userId, type: "wallet.card_added", title: `Added ${pm.brand} ending ${pm.last4}` });
  return { paymentMethodId: pm.id };
});

export const PATCH = route({ body: z.object({ id: z.string().uuid(), action: z.enum(["make_default", "remove"]) }) }, async ({ userId, body }) => {
  const { data: pm } = await db().from("payment_methods").select("id, is_default, provider, provider_ref").eq("id", body.id).eq("user_id", userId).neq("status", "detached").maybeSingle();
  if (!pm) throw notFound("Payment method");
  if (body.action === "make_default") {
    await db().from("payment_methods").update({ is_default: false }).eq("user_id", userId);
    await db().from("payment_methods").update({ is_default: true }).eq("id", pm.id);
    await db().from("agent_permissions").update({ default_payment_method_id: pm.id }).eq("user_id", userId);
  } else {
    const { count } = await db().from("payments").select("id", { count: "exact", head: true }).eq("payment_method_id", pm.id).in("status", ["created", "processing", "requires_authentication"]);
    if (count) throw bad("This card is being used for a pending purchase.");
    if (pm.provider === "stripe") await detachPaymentMethod(pm.provider_ref);
    await db().from("payment_methods").update({ status: "detached", is_default: false }).eq("id", pm.id);
    if (pm.is_default) await db().from("agent_permissions").update({ default_payment_method_id: null }).eq("user_id", userId);
  }
  return { ok: true };
});
