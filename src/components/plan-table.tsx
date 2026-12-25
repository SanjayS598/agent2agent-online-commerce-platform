import { Check, Minus } from "lucide-react";
import { searchableMarkets } from "@/lib/marketplaces/search";
import { feeForPlan, PLAN_LIMITS } from "@/lib/domain/plans";

const every = (m: number) => (m >= 60 ? (m === 60 ? "Every hour" : `Every ${m / 60} hours`) : `Every ${m} minutes`);
/** Free against Pro. The numbers come from the same settings the app enforces. */
export function PlanTable() {
  const { free, pro } = PLAN_LIMITS, tier = feeForPlan("free").tierCents / 100;
  const rows: [string, string | boolean, string | boolean][] = [
    [`Fee on the first $${tier} of a sale`, `${feeForPlan("free").bps / 100}%`, `${feeForPlan("pro").bps / 100}%`],
    ["The same with your own AI", `${feeForPlan("free", true).bps / 100}%`, `${feeForPlan("pro", true).bps / 100}%`],
    ["The same for local pickup", `${feeForPlan("free", false, true).bps / 100}%`, `${feeForPlan("pro", false, true).bps / 100}%`],
    [`Fee on everything above $${tier}`, `${feeForPlan("free").overBps / 100}%`, `${feeForPlan("pro").overBps / 100}%`],
    ["Buyer fee", "None", "None"],
    ["Listings", "No limit", "No limit"],
    ["Posting to other marketplaces", true, true],
    ["Buying missions at once", String(free.buyingMissions), String(pro.buyingMissions)],
    ...(searchableMarkets().length ? [["Checking other marketplaces for you", every(free.crossMarketScanMinutes), every(pro.crossMarketScanMinutes)] as [string, string, string]] : []),
    ["Selling several things toward a goal", false, true],
    ["Upgrades that repeat", false, true],
    ["Sales speed and recent prices", false, true],
  ];
  const cell = (v: string | boolean) => typeof v === "string" ? <span className="num font-bold">{v}</span> : v ? <><Check className="mx-auto size-5" strokeWidth={3} aria-hidden /><span className="sr-only">Included</span></> : <><Minus className="mx-auto size-5 text-faint" strokeWidth={2.6} aria-hidden /><span className="sr-only">Not included</span></>;
  return (
    <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-paper">
      <table className="w-full table-fixed text-[14px] sm:text-[15px]">
        <colgroup><col className="w-[44%] sm:w-1/2" /><col /><col /></colgroup>
        <thead><tr className="border-b border-line bg-surface text-[15px]"><td className="px-4 py-3.5 sm:px-6" /><th scope="col" className="px-2 py-3.5 font-bold">Free</th><th scope="col" className="bg-ink px-2 py-3.5 font-bold text-white">Pro</th></tr></thead>
        <tbody className="divide-y divide-line">{rows.map(([k, a, b]) => <tr key={k}><th scope="row" className="px-4 py-3.5 text-left font-medium sm:px-6">{k}</th><td className="px-2 py-3.5 text-center">{cell(a)}</td><td className="bg-surface px-2 py-3.5 text-center">{cell(b)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
