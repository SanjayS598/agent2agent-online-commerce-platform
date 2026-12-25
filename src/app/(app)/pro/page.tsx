import { requirePageUser } from "@/lib/server/auth";
import { usd } from "@/lib/money";
import { feeForPlan, planFor, PRO_PRICE_CENTS, subscriptionFor } from "@/lib/domain/plans";
import { stripeEnabled } from "@/lib/payments/stripe-setup";
import { PageHeader } from "@/components/ui";
import { DealBurst } from "@/components/motion";
import { PlanTable } from "@/components/plan-table";
import { PlanButton } from "@/components/app/plan-button";

export const metadata = { title: "Amidly Pro" };

export default async function Pro({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const user = await requirePageUser();
  const [plan, sub, sp] = await Promise.all([planFor(user.id), subscriptionFor(user.id), searchParams]);
  const until = sub.current_period_end ? new Date(sub.current_period_end).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : null;
  return (
    <div className="relative">
      {plan === "pro" && <DealBurst id={`pro-${sub.current_period_end}`} />}
      <PageHeader title={plan === "pro" ? "You're on Pro" : "Keep more of every sale"} description={plan === "pro" ? (sub.cancel_at_period_end ? `Pro ends on ${until}. You keep everything until then.` : until ? `Renews on ${until}.` : "Thanks for backing Amidly.") : `Pro cuts the fee on the first ${usd(feeForPlan("pro").tierCents)} of each sale from ${feeForPlan("free").bps / 100}% to ${feeForPlan("pro").bps / 100}% and lets your agent take on more. ${usd(PRO_PRICE_CENTS, { cents: true })} a month, cancel any time.`} />
      {sp.done && plan !== "pro" && <p className="mb-8 rounded-[14px] bg-bid-soft px-5 py-4 text-[15px] font-semibold">Your payment is being confirmed. Reload in a moment.</p>}
      <PlanTable />
      <div className="mt-6"><PlanButton plan={plan} canceling={sub.cancel_at_period_end} /></div>
      <p className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">Recommendations are never for sale. No one can pay to be shown to you, on either plan.</p>
    </div>
  );
}
