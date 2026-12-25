"use client";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { sellerNet } from "@/lib/domain/fees";
import { usd } from "@/lib/client/api";
import { Odometer } from "@/components/motion";
import { MoneyInput, Segmented, Switch } from "@/components/ui";

/** Drag a price and watch it split between you and the fee. */
export function FeeCalculator({ freeBps: freeBase, proBps: proBase, ownFreeBps, ownProBps, proCents }: { freeBps: number; proBps: number; ownFreeBps: number; ownProBps: number; proCents: number }) {
  const reduce = useReducedMotion();
  const [price, setPrice] = useState<number | null>(60000);
  const [ship, setShip] = useState<number | null>(0);
  const [plan, setPlan] = useState<"free" | "pro">("free");
  const [ownAi, setOwnAi] = useState(false);
  const freeBps = ownAi ? ownFreeBps : freeBase, proBps = ownAi ? ownProBps : proBase;
  const p = price ?? 0, bps = plan === "pro" ? proBps : freeBps, s = Math.min(ship ?? 0, p);
  const net = Math.max(0, sellerNet(p, bps, s)), fee = p - sellerNet(p, bps, 0);
  const pct = (c: number) => (p ? Math.max(0, (c / p) * 100) : 0);
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 160, damping: 20 };
  const breakEven = Math.ceil((proCents * 10000) / (freeBps - proBps) / 100) * 100;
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
        {([["You", net, "bg-ink"], ...(s ? [["Shipping", s, "bg-bid"]] : []), [`Platform fee, ${bps / 100}%`, fee, "bg-ask"]] as [string, number, string][]).map(([k, v, c]) => <div key={k} className="flex items-center gap-2"><span className={`size-3 rounded-[4px] ${c}`} /><dt className="text-ink-2">{k}</dt><dd>{usd(v)}</dd></div>)}
      </dl>
      <input type="range" min={500} max={300000} step={500} value={Math.min(300000, Math.max(500, p))} onChange={(e) => setPrice(Number(e.target.value))} aria-label="Sale price" className="mt-10 h-8 w-full cursor-grab accent-ink active:cursor-grabbing" />
      <div className="mt-4 grid items-end gap-4 sm:grid-cols-3">
        <label className="block"><span className="mb-1.5 block text-[14px] font-bold">Sale price</span><MoneyInput cents={price} onCents={setPrice} /></label>
        <label className="block"><span className="mb-1.5 block text-[14px] font-bold">Shipping you cover</span><MoneyInput cents={ship} onCents={setShip} /></label>
        <Segmented value={plan} onChange={setPlan} options={[{ value: "free", label: `Free, ${freeBps / 100}%` }, { value: "pro", label: `Pro, ${proBps / 100}%` }]} />
      </div>
      <div className="mt-4 max-w-[62ch]"><Switch checked={ownAi} onCheckedChange={setOwnAi} label="I bring my own AI" description="Your agent runs on your provider account, which you pay directly." /></div>
      <p className="num mt-6 max-w-[62ch] text-[15px] leading-relaxed text-ink-2">Pro costs {usd(proCents, { cents: true })} a month and pays for itself once you sell more than {usd(breakEven)} in a month. Buyers pay no platform fee.</p>
    </div>
  );
}
