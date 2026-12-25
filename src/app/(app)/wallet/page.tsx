import Link from "next/link";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { describeFee } from "@/lib/domain/fees";
import { trialDate } from "@/lib/domain/trial";
import { feeForPlan, planInfo, usesOwnAi } from "@/lib/domain/plans";
import { Chip, H2, PageHeader } from "@/components/ui";
import { Odometer } from "@/components/motion";
import { LimitBar, PaymentMethods, PayoutSetup } from "@/components/app/wallet-client";

export const metadata = { title: "Wallet" };
type Item = { item_title: string; id: string } | null;
const day = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const PAYOUT: Record<string, { label: string; tone: "good" | "warn" | "bad" | "neutral" }> = { paid: { label: "Paid", tone: "good" }, held: { label: "On hold", tone: "warn" }, failed: { label: "Failed", tone: "bad" }, reversed: { label: "Taken back", tone: "neutral" }, canceled: { label: "Canceled", tone: "neutral" } };
const PAY: Record<string, { label: string; tone: "good" | "warn" | "bad" | "neutral" }> = { succeeded: { label: "Paid", tone: "good" }, refunded: { label: "Refunded", tone: "neutral" }, partially_refunded: { label: "Part refunded", tone: "neutral" }, failed: { label: "Declined", tone: "bad" }, canceled: { label: "Canceled", tone: "neutral" }, requires_authentication: { label: "Needs you", tone: "warn" } };

export default async function Wallet({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const user = await requirePageUser();
  const all = (await searchParams).all === "1";
  const now = Date.now(), monthAgo = new Date(now - 31 * 864e5).toISOString();
  const [{ data: perms }, { data: methods }, { data: accounts }, { data: holds }, { data: outstanding }, { data: payouts }, { data: payments }, info, ownAi] = await Promise.all([
    db().from("agent_permissions").select("*").eq("user_id", user.id).single(),
    db().from("payment_methods").select("id, brand, last4, exp_month, exp_year, is_default, test_behavior, provider").eq("user_id", user.id).eq("status", "active").order("is_default", { ascending: false }),
    db().from("payout_accounts").select("id, bank_name, last4, status, is_default").eq("user_id", user.id).neq("status", "disabled").order("is_default", { ascending: false }),
    db().from("spending_reservations").select("amount_cents, status, created_at").eq("user_id", user.id).in("status", ["held", "captured"]).gte("created_at", monthAgo),
    db().rpc("outstanding_commitments", { p_user: user.id }),
    db().from("payouts").select("id, amount_cents, status, available_at, created_at, transactions(item_title, id)").eq("user_id", user.id).order("created_at", { ascending: false }).limit(200),
    db().from("payments").select("id, amount_cents, refunded_cents, status, created_at, transactions(item_title, id)").eq("user_id", user.id).order("created_at", { ascending: false }).limit(200),
    planInfo(user.id), usesOwnAi(user.id),
  ]);
  const since = (ms: number) => (holds ?? []).filter((h) => new Date(h.created_at).getTime() >= now - ms).reduce((s, h) => s + h.amount_cents, 0);
  const plan = info.plan, rate = feeForPlan(plan, ownAi);
  const feeLine = `Your seller fee${info.onTrial ? ` on your Pro trial, until ${trialDate(info.trialEnds!)}` : plan === "pro" ? " on Pro" : ""}${ownAi ? " with your own AI" : ""}: ${describeFee(rate)}. Pickups start at ${feeForPlan(plan, ownAi, true).bps / 100}%.`;
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const sum = (f: (s: string) => boolean) => (payouts ?? []).filter((p) => f(p.status)).reduce((s, p) => s + p.amount_cents, 0);
  const pending = sum((s) => ["pending", "scheduled", "in_transit", "held"].includes(s)), paid = sum((s) => s === "paid");
  const refunds = (payments ?? []).reduce((s, p) => s + (p.refunded_cents || (p.status === "refunded" ? p.amount_cents : 0)), 0);
  const history = [
    ...(payouts ?? []).map((p) => ({ id: `o${p.id}`, at: p.created_at, t: p.transactions as unknown as Item, cents: p.amount_cents, sign: "+", what: "Payout", receipt: p.status === "paid", st: PAYOUT[p.status] ?? { label: p.available_at ? `Arrives ${day(p.available_at)}` : "On its way", tone: "neutral" as const } })),
    ...(payments ?? []).map((p) => ({ id: `p${p.id}`, at: p.created_at, t: p.transactions as unknown as Item, cents: p.amount_cents, sign: "−", what: p.refunded_cents ? `Payment, ${usd(p.refunded_cents)} refunded` : "Payment", receipt: ["succeeded", "refunded", "partially_refunded"].includes(p.status), st: PAY[p.status] ?? { label: "Processing", tone: "neutral" as const } })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <>
      <PageHeader title="Wallet" description="How you pay, how you get paid, and how much your agent can spend." />
      <dl className="num grid divide-line overflow-hidden rounded-[var(--radius-panel)] border border-line max-sm:divide-y sm:grid-cols-3 sm:divide-x">
        {([["On its way to you", pending], ["Paid out", paid], ["Refunded to you", refunds]] as const).map(([k, v]) => <div key={k} className="p-5 sm:p-6"><dt className="text-[15px] font-semibold text-ink-2">{k}</dt><dd className="display mt-2 text-[34px] sm:text-[40px]"><Odometer value={usd(v)} /></dd></div>)}
      </dl>

      <section className="mt-12">
        <H2 href="/settings?tab=permissions" link="Change limits">What your agent can spend</H2>
        <div className="space-y-5">
          <LimitBar label="Today" used={since(now - midnight.getTime())} limit={perms?.daily_limit_cents ?? 0} />
          <LimitBar label="Last 7 days" used={since(7 * 864e5)} limit={perms?.weekly_limit_cents ?? 0} />
          <LimitBar label="Last 30 days" used={since(30 * 864e5)} limit={perms?.monthly_limit_cents ?? 0} />
          <LimitBar label="Promised right now" used={Number(outstanding ?? 0)} limit={perms?.max_outstanding_cents ?? 0} />
        </div>
        <p className="num mt-5 max-w-[70ch] text-[14.5px] leading-relaxed text-ink-2">Up to {usd(perms?.max_per_transaction_cents)} per purchase. {perms?.auto_purchase_enabled ? `Your agent can buy without asking${perms.approval_threshold_cents ? ` under ${usd(perms.approval_threshold_cents)}` : ""}.` : "Your agent asks before every purchase."}</p>
      </section>

      <section className="mt-12"><H2>Cards</H2><PaymentMethods methods={methods ?? []} /></section>
      <section className="mt-12"><H2>Bank accounts</H2><PayoutSetup accounts={accounts ?? []} /></section>

      <section className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-4 rounded-[var(--radius-panel)] bg-surface p-6 sm:p-8">
        <p className="display num text-[44px]">{feeForPlan(plan, ownAi).bps / 100}%</p>
        <p className="min-w-[220px] flex-1 text-[15px] leading-relaxed text-ink-2">{plan === "pro" ? `${feeLine} Buyers never pay a platform fee.` : `${feeLine} Buyers never pay one. Pro starts at ${feeForPlan("pro", ownAi).bps / 100}%.`}</p>
        {!ownAi && feeForPlan(plan, true).bps < rate.bps && <Link href="/settings?tab=ai" className="text-[15px] font-bold"><span className="meet-line">Lower it with your own AI</span></Link>}
        <Link href="/pricing" className="text-[15px] font-bold"><span className="meet-line">Work out a sale</span></Link>
        {!info.paid && <Link href="/pro" className="text-[15px] font-bold"><span className="meet-line">See Pro</span></Link>}
      </section>

      <section className="mt-12">
        <H2>History</H2>
        {!history.length ? <p className="text-[15px] text-ink-2">Payments, payouts and refunds show up here.</p> : (
          <ul className="snap space-y-0.5">
            {history.slice(0, all ? 400 : 12).map((h) => (
              <li key={h.id} className="group -mx-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[16px] px-3 py-3 hover:bg-surface">
                <div className="min-w-0 flex-1 basis-[200px]"><Link href={h.t ? `/transactions/${h.t.id}` : "/transactions"} className="block truncate text-[16px] font-bold"><span className="meet-line">{h.t?.item_title ?? h.what}</span></Link><p className="num text-[13.5px] text-ink-2">{h.what}, {day(h.at)}</p></div>
                <Chip tone={h.st.tone}>{h.st.label}</Chip>
                <span className="num wide w-24 text-right text-[18px] font-bold">{h.sign}{usd(h.cents)}</span>
                <span className="w-16 text-right">{h.t && h.receipt && <a href={`/api/transactions/${h.t.id}/receipt`} download className="text-[14px] font-semibold" aria-label={`Download receipt for ${h.t.item_title}`}><span className="meet-line">Receipt</span></a>}</span>
              </li>))}
          </ul>)}
        {!all && history.length > 12 && <Link href="/wallet?all=1" scroll={false} className="mt-4 inline-block text-[15px] font-bold"><span className="meet-line">Show all {history.length}</span></Link>}
      </section>
    </>
  );
}
