"use client";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { capRate, describeFee, type FeeRate, platformFee, sellerNet } from "@/lib/domain/fees";
import { usd } from "@/lib/client/api";
import { Odometer } from "@/components/motion";
import { MoneyInput, Segmented, Switch } from "@/components/ui";

/** Drag a price and watch it split between you and the fee. */
export function FeeCalculator({ rates, pickupBps, prices, paysOffAt }: { rates: Record<"free" | "pro" | "ownFree" | "ownPro", FeeRate>; pickupBps: number; prices: Record<"ours" | "own", { month: number; year: number }>; paysOffAt: Record<"ours" | "own", number> }) {
  const reduce = useReducedMotion();
  const [price, setPrice] = useState<number | null>(60000);
  const [ship, setShip] = useState<number | null>(0);
  const [plan, setPlan] = useState<"free" | "pro">("free");
  const [ownAi, setOwnAi] = useState(false);
  const [pickup, setPickup] = useState(false);
  const pick = (r: FeeRate) => (pickup ? capRate(r, pickupBps) : r), freeRate = pick(ownAi ? rates.ownFree : rates.free), proRate = pick(ownAi ? rates.ownPro : rates.pro);
  const p = price ?? 0, rate = plan === "pro" ? proRate : freeRate, s = pickup ? 0 : Math.min(ship ?? 0, p);
  const net = Math.max(0, sellerNet(p, rate, s)), fee = platformFee(p, rate);
  const pct = (c: number) => (p ? Math.max(0, (c / p) * 100) : 0);
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 160, damping: 20 };
  return (
    <div>
      <p className="text-[17px] font-semibold text-ink-2">You keep</p>
      <p className="display text-[64px] leading-none sm:text-[96px]" aria-live="polite"><Odometer value={usd(net)} /></p>
      <div className="mt-8 flex h-14 gap-1.5 overflow-hidden sm:h-16" role="img" aria-label={`${usd(net)} to you, ${usd(fee)} fee, ${usd(s)} shipping`}>
        <motion.div className="h-full rounded-[12px] bg-ink" initial={reduce ? false : { width: "0%" }} animate={{ width: `${pct(net)}%` }} transition={spring} />
        {s > 0 && <motion.div className="h-full rounded-[12px] bg-bid" initial={{ width: "0%" }} animate={{ width: `${pct(s)}%` }} transition={spring} />}
        <motion.div className="h-full min-w-2 rounded-[12px] bg-ask" initial={reduce ? false : { width: "60%" }} animate={{ width: `${pct(fee)}%` }} transition={spring} />
      </div>
      <dl className="num mt-4 flex flex-wrap gap-x-8 gap-y-2 text-[15px] font-semibold">
        {([["You", net, "bg-ink"], ...(s ? [["Shipping", s, "bg-bid"]] : []), [`Platform fee, ${p ? Math.round((fee / p) * 1000) / 10 : 0}% overall`, fee, "bg-ask"]] as [string, number, string][]).map(([k, v, c]) => <div key={k} className="flex items-center gap-2"><span className={`size-3 rounded-[4px] ${c}`} /><dt className="text-ink-2">{k}</dt><dd>{usd(v)}</dd></div>)}
      </dl>
      <input type="range" min={500} max={300000} step={500} value={Math.min(300000, Math.max(500, p))} onChange={(e) => setPrice(Number(e.target.value))} aria-label="Sale price" className="mt-10 h-8 w-full cursor-grab accent-ink active:cursor-grabbing" />
      <div className="mt-4 grid items-end gap-4 sm:grid-cols-3">
        <label className="block"><span className="mb-1.5 block text-[14px] font-bold">Sale price</span><MoneyInput cents={price} onCents={setPrice} /></label>
        <label className="block"><span className="mb-1.5 block text-[14px] font-bold">Shipping you cover</span><MoneyInput cents={ship} onCents={setShip} /></label>
        <Segmented value={plan} onChange={setPlan} options={[{ value: "free", label: "Free" }, { value: "pro", label: "Pro" }]} />
      </div>
      <div className="mt-4 max-w-[62ch]"><Switch checked={pickup} onCheckedChange={setPickup} label="Local pickup" description="The buyer collects it, so there's nothing to ship." /><Switch checked={ownAi} onCheckedChange={setOwnAi} label="I bring my own AI" description="Your agent runs on your provider account, which you pay directly." /></div>
      <p className="num mt-6 max-w-[62ch] text-[15px] leading-relaxed text-ink-2">You pay {describeFee(rate)}. Pro costs {usd(prices[ownAi ? "own" : "ours"].month)} a month or {usd(prices[ownAi ? "own" : "ours"].year)} a year, and pays for itself after {paysOffAt[ownAi ? "own" : "ours"]} shipped sales a month of {usd(rate.tierCents)} or more. Buyers pay no platform fee.</p>
    </div>
  );
}
