import { z } from "zod";
import { route, bad, conflict } from "@/lib/server/http";
import { serverEnv } from "@/lib/env";
import { ledger } from "@/lib/domain/ledger";
import { planInfo, PRO_PRICE_CENTS, setSubscription } from "@/lib/domain/plans";
import { syncFloorsFor } from "@/lib/domain/selling";
import { proCheckout, setCancelAtPeriodEnd, stripeEnabled } from "@/lib/payments/stripe-setup";

export const POST = route({ rate: [10, 60], body: z.object({ action: z.enum(["start", "cancel", "keep"]) }) }, async ({ user, userId, body }) => {
  const { sub, paid, onTrial, trialEnds } = await planInfo(userId);
  if (body.action === "start") {
    if (paid) throw conflict("You're already on Pro.", "already_pro");
    if (stripeEnabled()) {
      if (!serverEnv.stripeProPriceId) throw bad("Pro isn't available to buy yet.", "not_configured");
      return { url: await proCheckout(userId, user!.email, onTrial ? trialEnds : null) };
    }
    // Sandbox: no money moves, and the page says so.
    const end = new Date((onTrial ? trialEnds!.getTime() : Date.now()) + 30 * 864e5);
    await setSubscription(userId, { plan: "pro", status: "active", provider: "sandbox", current_period_end: end.toISOString(), cancel_at_period_end: false });
    await ledger({ kind: "subscription", amountCents: PRO_PRICE_CENTS, provider: "sandbox", entryKey: `sub:${userId}:${end.toISOString().slice(0, 10)}`, userId });
    await syncFloorsFor(userId);
    return { plan: "pro" };
  }
  if (!paid) throw bad(onTrial ? "Your trial ends on its own. There's nothing to cancel." : "You're on the Free plan.");
  const cancel = body.action === "cancel";
  if (sub.provider === "stripe" && sub.provider_ref) await setCancelAtPeriodEnd(sub.provider_ref, cancel);
  await setSubscription(userId, { plan: "pro", cancel_at_period_end: cancel });
  return { ok: true };
});
