import { z } from "zod";
import { route, bad, forbidden } from "@/lib/server/http";
import { db, must } from "@/lib/supabase/admin";
import { payoutOnboardingLink, stripeEnabled } from "@/lib/payments/stripe-setup";
import { releaseHeldPayouts } from "@/lib/domain/transactions";
import { logActivity } from "@/lib/domain/activity";

export const POST = route({ rate: [10, 60], body: z.object({ kind: z.enum(["sandbox", "stripe"]), bankName: z.string().max(40).default("Sandbox Checking") }) }, async ({ user, userId, body, via }) => {
  if (via !== "session") throw forbidden();
  if (body.kind === "stripe" && stripeEnabled()) return { url: await payoutOnboardingLink(userId, user!.email) };
  if (stripeEnabled()) throw bad("Connect your bank through Stripe.");
  await db().from("payout_accounts").update({ is_default: false }).eq("user_id", userId);
  const acct = must(await db().from("payout_accounts").insert({ user_id: userId, provider: "sandbox", provider_account_ref: `sbx_acct_${crypto.randomUUID().slice(0, 12)}`, bank_name: body.bankName, last4: "6789", status: "active", is_default: true, is_sandbox: true }).select("id").single(), "payout");
  await db().from("agent_permissions").update({ default_payout_account_id: acct.id }).eq("user_id", userId);
  const released = await releaseHeldPayouts(userId);
  await logActivity({ userId, type: "wallet.payout_added", title: "Payout account connected", detail: released ? `Sending ${released} waiting ${released === 1 ? "payout" : "payouts"}.` : undefined, tone: "positive" });
  return { payoutAccountId: acct.id };
});
