import { z } from "zod";
import { route, forbidden } from "@/lib/server/http";
import { db, must } from "@/lib/supabase/admin";
import { payoutOnboardingLink, stripeEnabled } from "@/lib/payments/stripe-setup";
import { logActivity } from "@/lib/domain/activity";

export const POST = route({ rate: [10, 60], body: z.object({ kind: z.enum(["sandbox", "stripe"]), bankName: z.string().max(40).default("Sandbox Checking") }) }, async ({ user, userId, body, via }) => {
  if (via !== "session") throw forbidden();
  if (body.kind === "stripe" && stripeEnabled()) return { url: await payoutOnboardingLink(userId, user!.email) };
  await db().from("payout_accounts").update({ is_default: false }).eq("user_id", userId);
  const acct = must(await db().from("payout_accounts").insert({ user_id: userId, provider: "sandbox", provider_account_ref: `sbx_acct_${crypto.randomUUID().slice(0, 12)}`, bank_name: body.bankName, last4: "6789", status: "active", is_default: true, is_sandbox: true }).select("id").single(), "payout");
  await db().from("agent_permissions").update({ default_payout_account_id: acct.id }).eq("user_id", userId);
  // Release any payouts that were held waiting for an account.
  const { data: held } = await db().from("payouts").select("id, amount_cents").eq("user_id", userId).eq("status", "held");
  for (const p of held ?? []) await db().from("payouts").update({ status: "paid", payout_account_id: acct.id, provider_ref: `sbx_po_${p.id.slice(0, 10)}`, available_at: new Date().toISOString() }).eq("id", p.id);
  await logActivity({ userId, type: "wallet.payout_added", title: "Payout account connected", detail: held?.length ? `Released ${held.length} held payout(s).` : undefined, tone: "positive" });
  return { payoutAccountId: acct.id };
});
