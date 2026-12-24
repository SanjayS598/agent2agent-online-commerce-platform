import { requirePageUser } from "@/lib/server/auth";
import { usd } from "@/lib/money";
import { feeBpsForPlan, planFor, PLAN_LIMITS, PRO_PRICE_CENTS, subscriptionFor } from "@/lib/domain/plans";
import { stripeEnabled } from "@/lib/payments/stripe-setup";
import { PageHeader } from "@/components/ui";
import { DealBurst } from "@/components/motion";
import { PlanButton } from "@/components/app/plan-button";

export const metadata = { title: "Amidly Pro" };

export default async function Pro({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const user = await requirePageUser();
  const [plan, sub, sp] = await Promise.all([planFor(user.id), subscriptionFor(user.id), searchParams]);
  const { free, pro } = PLAN_LIMITS, every = (m: number) => (m >= 60 ? (m === 60 ? "Every hour" : `Every ${m / 60} hours`) : `Every ${m} minutes`);
  const rows: [string, string, string][] = [
    ["Seller fee", `${feeBpsForPlan("free") / 100}%`, `${feeBpsForPlan("pro") / 100}%`],
    ["Buying missions at once", String(free.buyingMissions), String(pro.buyingMissions)],
    ["Checking other marketplaces", every(free.crossMarketScanMinutes), every(pro.crossMarketScanMinutes)],
    ["Selling several things to a goal", "Not included", "Included"],
    ["Upgrades that repeat", "Not included", "Included"],
    ["Sales speed and recent prices", "Not included", "Included"],
  ];
  const until = sub.current_period_end ? new Date(sub.current_period_end).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : null;
  return (
    <div className="relative">
      {plan === "pro" && <DealBurst id={`pro-${sub.current_period_end}`} />}
      <PageHeader title={plan === "pro" ? "You're on Pro" : "Keep more of every sale"} description={plan === "pro" ? (sub.cancel_at_period_end ? `Pro ends on ${until}. You keep everything until then.` : until ? `Renews on ${until}.` : "Thanks for backing Amidly.") : `Pro halves your seller fee and lets your agent take on more. ${usd(PRO_PRICE_CENTS, { cents: true })} a month, cancel any time.`} />
      {sp.done && plan !== "pro" && <p className="mb-8 rounded-[18px] bg-bid-soft px-5 py-4 text-[15px] font-semibold">Your payment is being confirmed. Reload in a moment.</p>}
      <div className="grid grid-cols-2 gap-x-1.5 sm:grid-cols-[minmax(0,1.2fr)_1fr_1fr]">
        <span className="hidden sm:block" /><p className="wide rounded-t-[22px] bg-surface px-4 pb-2 pt-5 text-[20px] font-bold sm:px-6">Free</p><p className="wide rounded-t-[22px] bg-ink px-4 pb-2 pt-5 text-[20px] font-bold text-white sm:px-6">Pro</p>
        {rows.map(([k, a, b], i) => { const last = i === rows.length - 1 ? "rounded-b-[22px] pb-6" : ""; return (
          <div key={k} className="contents">
            <p className="col-span-2 row-auto hidden self-center py-4 pr-4 text-[16px] font-bold sm:col-span-1 sm:block">{k}</p>
            <p className={`bg-surface px-4 py-4 text-[16px] sm:px-6 ${last}`}><span className="mb-0.5 block text-[12.5px] text-ink-2 sm:hidden">{k}</span><span className={a === "Not included" ? "text-ink-2" : "num font-bold"}>{a}</span></p>
            <p className={`bg-ink px-4 py-4 text-[16px] text-white sm:px-6 ${last}`}><span className="mb-0.5 block text-[12.5px] text-white/80 sm:hidden">{k}</span><span className="num font-bold">{b}</span></p>
          </div>); })}
      </div>
      <div className="mt-10"><PlanButton plan={plan} canceling={sub.cancel_at_period_end} /></div>
      {!stripeEnabled() && <p className="mt-4 text-[14px] text-ink-2">Sandbox: turning Pro on here charges nothing.</p>}
      <p className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">Recommendations are never for sale. No one can pay to be shown to you, on either plan.</p>
    </div>
  );
}
