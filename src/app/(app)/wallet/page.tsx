import Link from "next/link";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { cn } from "@/lib/cn";
import { Chip, PageHeader } from "@/components/ui";
import { PaymentMethods, PayoutSetup } from "@/components/app/wallet-client";

export const metadata = { title: "Wallet" };

export default async function Wallet() {
  const user = await requirePageUser();
  const now = Date.now();
  const monthAgo = new Date(now - 31 * 864e5).toISOString();
  const [{ data: perms }, { data: methods }, { data: account }, { data: holds }, { data: payouts }] = await Promise.all([
    db().from("agent_permissions").select("*").eq("user_id", user.id).single(),
    db().from("payment_methods").select("id, brand, last4, exp_month, exp_year, is_default, test_behavior, provider").eq("user_id", user.id).eq("status", "active").order("is_default", { ascending: false }),
    db().from("payout_accounts").select("bank_name, last4, status").eq("user_id", user.id).order("is_default", { ascending: false }).limit(1).maybeSingle(),
    db().from("spending_reservations").select("amount_cents, status, created_at, user_approved, negotiation_id").eq("user_id", user.id).in("status", ["held", "captured"]).gte("created_at", monthAgo),
    db().from("payouts").select("id, amount_cents, status, available_at, created_at, transactions(item_title, id)").eq("user_id", user.id).order("created_at", { ascending: false }).limit(12),
  ]);
  const since = (ms: number) => (holds ?? []).filter((h) => new Date(h.created_at).getTime() >= now - ms).reduce((s, h) => s + h.amount_cents, 0);
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  const usage = [
    { k: "Today", used: since(now - startOfDay.getTime()), limit: perms?.daily_limit_cents ?? 0 },
    { k: "This week", used: since(7 * 864e5), limit: perms?.weekly_limit_cents ?? 0 },
    { k: "This month", used: since(30 * 864e5), limit: perms?.monthly_limit_cents ?? 0 },
  ];
  const held = (holds ?? []).filter((h) => h.status === "held").reduce((s, h) => s + h.amount_cents, 0);
  const pending = (payouts ?? []).filter((p) => p.status !== "paid" && p.status !== "failed").reduce((s, p) => s + p.amount_cents, 0);
  const paid = (payouts ?? []).filter((p) => p.status === "paid").reduce((s, p) => s + p.amount_cents, 0);

  return (
    <>
      <PageHeader title="Wallet" description="How you pay, how you get paid, and how much your agent can spend." />
      <section>
        <div className="mb-4 flex items-baseline justify-between"><h2 className="wide text-[20px] font-semibold">Spending limits</h2><Link href="/settings?tab=permissions" className="text-[13px] font-medium text-muted hover:text-ink">Change limits</Link></div>
        <div className="grid gap-3 sm:grid-cols-3">
          {usage.map((u) => { const pct = u.limit ? Math.min(100, (u.used / u.limit) * 100) : 0; return (
            <div key={u.k} className="rounded-[16px] border border-line p-5">
              <p className="text-[13px] text-muted">{u.k}</p>
              <p className="num wide mt-1 text-[24px] font-semibold">{usd(u.used)}<span className="text-[15px] font-normal text-muted"> of {usd(u.limit)}</span></p>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface"><div className={cn("h-full rounded-full transition-[width] duration-700", pct > 85 ? "bg-warn" : "bg-bid")} style={{ width: `${pct}%` }} /></div>
            </div>); })}
        </div>
        <p className="num mt-3 text-[13px] text-muted">Up to {usd(perms?.max_per_transaction_cents)} per purchase. {perms?.auto_purchase_enabled ? `Your agent can buy without asking${perms.approval_threshold_cents ? ` under ${usd(perms.approval_threshold_cents)}` : ""}.` : "Your agent asks before every purchase."}{held ? ` ${usd(held)} is reserved for deals in progress.` : ""}</p>
      </section>

      <section className="mt-12">
        <h2 className="wide mb-4 text-[20px] font-semibold">Payment methods</h2>
        <PaymentMethods methods={methods ?? []} />
      </section>

      <section className="mt-12">
        <h2 className="wide mb-4 text-[20px] font-semibold">Payouts</h2>
        <PayoutSetup account={account} />
        {!!payouts?.length && (
          <>
            <dl className="num mt-6 flex gap-10"><div><dt className="text-[13px] text-muted">On the way</dt><dd className="wide text-[22px] font-semibold">{usd(pending)}</dd></div><div><dt className="text-[13px] text-muted">Paid out</dt><dd className="wide text-[22px] font-semibold">{usd(paid)}</dd></div></dl>
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {payouts.map((p) => { const t = p.transactions as unknown as { item_title: string; id: string } | null; return (
                <li key={p.id} className="flex items-center gap-4 py-3 text-[14px]">
                  <Link href={t ? `/transactions/${t.id}` : "#"} className="flex-1 truncate hover:underline">{t?.item_title ?? "Payout"}</Link>
                  <Chip tone={p.status === "paid" ? "good" : p.status === "held" ? "warn" : "neutral"}>{p.status === "paid" ? "Paid" : p.status === "held" ? "On hold" : p.available_at ? `Arrives ${new Date(p.available_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Pending"}</Chip>
                  <span className="num w-24 text-right font-semibold">{usd(p.amount_cents)}</span>
                </li>); })}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
