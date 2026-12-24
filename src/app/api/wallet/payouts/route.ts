import { z } from "zod";
import { route, bad, forbidden, notFound } from "@/lib/server/http";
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

export const PATCH = route({ rate: [20, 60], body: z.object({ id: z.string().uuid(), action: z.enum(["make_default", "remove"]) }) }, async ({ userId, body, via }) => {
  if (via !== "session") throw forbidden();
  const { data: acct } = await db().from("payout_accounts").select("id, is_default, status").eq("id", body.id).eq("user_id", userId).neq("status", "disabled").maybeSingle();
  if (!acct) throw notFound("Payout account");
  if (body.action === "make_default") {
    if (acct.status !== "active") throw bad("Finish setting this account up first.");
    await db().from("payout_accounts").update({ is_default: false }).eq("user_id", userId);
    await db().from("payout_accounts").update({ is_default: true }).eq("id", acct.id);
    await db().from("agent_permissions").update({ default_payout_account_id: acct.id }).eq("user_id", userId);
    return { ok: true };
  }
  const { count } = await db().from("payouts").select("id", { count: "exact", head: true }).eq("payout_account_id", acct.id).not("status", "in", "(paid,failed,canceled,reversed)");
  if (count) throw bad("Money is on its way to this account. You can remove it once that arrives.", "payout_pending");
  // Kept but disabled: past payouts still point at it.
  must(await db().from("payout_accounts").update({ status: "disabled", is_default: false }).eq("id", acct.id).select("id"), "payout account");
  if (acct.is_default) {
    const { data: next } = await db().from("payout_accounts").select("id").eq("user_id", userId).eq("status", "active").limit(1).maybeSingle();
    if (next) await db().from("payout_accounts").update({ is_default: true }).eq("id", next.id);
    await db().from("agent_permissions").update({ default_payout_account_id: next?.id ?? null }).eq("user_id", userId);
  }
  await logActivity({ userId, type: "wallet.payout_removed", title: "Payout account removed" });
  return { ok: true };
});
