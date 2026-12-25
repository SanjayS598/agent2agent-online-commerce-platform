import { requirePageUser } from "@/lib/server/auth";
import { usd } from "@/lib/money";
import { feeForPlan, planInfo, PRO_PRICE_CENTS, PRO_YEAR_CENTS, proPrice } from "@/lib/domain/plans";
import { trialDate } from "@/lib/domain/trial";
import { proIntervals, stripeEnabled } from "@/lib/payments/stripe-setup";
import { PageHeader } from "@/components/ui";
import { DealBurst } from "@/components/motion";
import { PlanTable } from "@/components/plan-table";
import { PlanButton } from "@/components/app/plan-button";

export const metadata = { title: "Amidly Pro" };

export default async function Pro({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const user = await requirePageUser();
  const [{ sub, paid, onTrial, trialEnds }, sp] = await Promise.all([planInfo(user.id), searchParams]);
  const intervals = proIntervals(), now = new Date();
  const price = [intervals.includes("year") ? `${usd(PRO_YEAR_CENTS)} a year` : "", intervals.includes("month") ? `${usd(PRO_PRICE_CENTS)} a month` : ""].filter(Boolean).join(" or ") || `${usd(PRO_PRICE_CENTS)} a month`;
  // Stripe can't start billing less than 48 hours out, so late in a trial the first charge is today.
  const billsLater = onTrial && trialEnds!.getTime() > now.getTime() + 49 * 3600e3;
  const until = sub.current_period_end ? new Date(sub.current_period_end).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : null;
  return (
    <div className="relative">
      {paid && <DealBurst id={`pro-${sub.current_period_end}`} />}
      <PageHeader title={onTrial ? "You're trying Pro" : paid ? "You're on Pro" : "Keep more of every sale"} description={onTrial ? `Pro is free until ${trialDate(trialEnds!)}. Then you move to Free, and nothing is charged unless you choose to keep it. Keeping it costs ${price}${billsLater ? `, starting ${trialDate(trialEnds!)}` : ", starting today"}.` : paid ? (sub.cancel_at_period_end ? `Pro ends on ${until}. You keep everything until then.` : until ? `Renews on ${until}.` : "Thanks for backing Amidly.") : `Pro cuts the fee on the first ${usd(feeForPlan("pro").tierCents)} of each sale from ${feeForPlan("free").bps / 100}% to ${feeForPlan("pro").bps / 100}% and lets your agent take on more. ${price}, cancel any time.`} />
      {sp.done && !paid && <p className="mb-8 rounded-[14px] bg-bid-soft px-5 py-4 text-[15px] font-semibold">Your payment is being confirmed. Reload in a moment.</p>}
      <PlanTable />
      <div className="mt-6"><PlanButton paid={paid} trial={onTrial} canceling={sub.cancel_at_period_end} prices={intervals.map((i) => ({ interval: i, cents: proPrice(i) }))} /></div>
      <p className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">Recommendations are never for sale. No one can pay to be shown to you, on either plan.</p>
    </div>
  );
}
