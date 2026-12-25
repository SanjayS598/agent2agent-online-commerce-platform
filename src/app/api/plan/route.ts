import { z } from "zod";
import { route, bad, conflict } from "@/lib/server/http";
import { ledger } from "@/lib/domain/ledger";
import { planInfo, proPrice, sandboxRef, setSubscription, usesOwnAi } from "@/lib/domain/plans";
import { syncFloorsFor } from "@/lib/domain/selling";
import { proCheckout, proOffers, proPriceId, setCancelAtPeriodEnd, stripeEnabled } from "@/lib/payments/stripe-setup";

export const POST = route({ rate: [10, 60], body: z.object({ action: z.enum(["start", "cancel", "keep"]), interval: z.enum(["month", "year"]).default("month"), ownAi: z.boolean().optional() }) }, async ({ user, userId, body }) => {
  const { sub, paid, onTrial, trialEnds } = await planInfo(userId);
  if (body.action === "start") {
    if (paid) throw conflict("You're already on Pro.", "already_pro");
    // The discount goes by the AI the agent really uses, and nobody is charged a price other than the one they saw.
    const own = (await usesOwnAi(userId)) && proOffers().some((o) => o.own);
    if (body.ownAi !== undefined && body.ownAi !== own) throw conflict(own ? "Your agent runs on your own AI, so your price is lower. Reload to see it." : "Connect your own AI first to get this price.", "price_changed");
    if (stripeEnabled()) {
      const price = proPriceId(body.interval, own);
      if (!price) throw bad(`Pro can't be bought by the ${body.interval} yet.`, "not_configured");
      return { url: await proCheckout(userId, user!.email, price, onTrial ? trialEnds : null) };
    }
    // Sandbox: no money moves, and the page says so.
    const end = new Date((onTrial ? trialEnds!.getTime() : Date.now()) + (body.interval === "year" ? 365 : 30) * 864e5);
    await setSubscription(userId, { plan: "pro", status: "active", provider: "sandbox", provider_ref: sandboxRef(userId, body.interval), current_period_end: end.toISOString(), cancel_at_period_end: false });
    await ledger({ kind: "subscription", amountCents: proPrice(body.interval, own), provider: "sandbox", entryKey: `sub:${userId}:${end.toISOString().slice(0, 10)}`, userId });
    await syncFloorsFor(userId);
    return { plan: "pro" };
  }
  if (!paid) throw bad(onTrial ? "Your trial ends on its own. There's nothing to cancel." : "You're on the Free plan.");
  const cancel = body.action === "cancel";
  if (sub.provider === "stripe" && sub.provider_ref) await setCancelAtPeriodEnd(sub.provider_ref, cancel);
  await setSubscription(userId, { plan: "pro", cancel_at_period_end: cancel });
  return { ok: true };
});
