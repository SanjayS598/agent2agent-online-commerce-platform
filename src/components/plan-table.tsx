import { Check, Minus } from "lucide-react";
import { searchableMarkets } from "@/lib/marketplaces/search";
import { feeBpsForPlan, PLAN_LIMITS } from "@/lib/domain/plans";

const every = (m: number) => (m >= 60 ? (m === 60 ? "Every hour" : `Every ${m / 60} hours`) : `Every ${m} minutes`);
/** Free against Pro. The numbers come from the same settings the app enforces. */
export function PlanTable() {
  const { free, pro } = PLAN_LIMITS;
  const rows: [string, string | boolean, string | boolean][] = [
    ["Seller fee, only when it sells", `${feeBpsForPlan("free") / 100}%`, `${feeBpsForPlan("pro") / 100}%`],
    ["Seller fee with your own AI", `${feeBpsForPlan("free", true) / 100}%`, `${feeBpsForPlan("pro", true) / 100}%`],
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
