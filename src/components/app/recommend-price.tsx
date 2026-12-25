"use client";
import { describeFee } from "@/lib/domain/fees";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { api, timeAgo, usd } from "@/lib/client/api";
import { Button, Chip } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Recommendation } from "@/lib/domain/pricing-model";
import { Reveal } from "./selling-terms";

type Rec = Recommendation & { productKey: string | null; sellerShippingCents: number };
const TONE = { high: "good", medium: "bid", low: "warn", none: "neutral" } as const;
const TIER = { quick: "Sell quickly", balanced: "Balanced", max: "Maximize value" } as const;

/** Evidence and three options. Nothing is filled in until the seller taps one. */
export function RecommendPrice({ input, disabled, selected, onPick }: { input: () => Record<string, unknown>; disabled?: string; selected: number | null; onPick: (cents: number, rec: Rec) => void }) {
  const [rec, setRec] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState(false);
  async function run() { setBusy(true); try { setRec((await api<{ recommendation: Rec }>("/api/market/recommend", { body: input() })).recommendation); } catch { /* the toast says why */ } finally { setBusy(false); } }
  const lo = rec?.lowCents ?? 0, hi = rec?.highCents ?? 1;
  const span = rec ? Math.max(1, Math.max(hi, ...rec.tiers.map((t) => t.priceCents)) - Math.min(lo, ...rec.tiers.map((t) => t.priceCents))) : 1;
  const base = rec ? Math.min(lo, ...rec.tiers.map((t) => t.priceCents)) : 0;
  const at = (c: number) => `${4 + ((c - base) / span) * 92}%`;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="bid" onClick={run} loading={busy} disabled={!!disabled}>{rec ? "Recommend again" : "Recommend price"}</Button>
        <p className="text-[13.5px] text-ink-2">{disabled ?? "Checks sales, similar listings, condition and demand. You decide."}</p>
      </div>
      <AnimatePresence>
        {rec && !rec.available && <motion.p initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} className="mt-4 rounded-[14px] bg-warn-soft px-4 py-3 text-[14px] font-medium">There isn&apos;t enough price data on this item to suggest a number. Look at what similar things sell for and choose your own price.</motion.p>}
        {rec?.available && (
          <motion.div key={rec.valueCents} initial={{ opacity: 0, scaleX: 0.88 }} animate={{ opacity: 1, scaleX: 1 }} transition={{ type: "spring", bounce: 0.3, duration: 0.6 }} className="mt-5 rounded-[var(--radius-panel)] bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <p className="text-[14px] font-semibold text-ink-2">Market range <span className="num wide ml-1 text-[22px] font-bold text-ink">{usd(rec.lowCents)} to {usd(rec.highCents)}</span></p>
              <Chip tone={TONE[rec.confidence]}>{rec.confidence} confidence</Chip>
            </div>
            <div className="relative mt-5 h-8" aria-hidden>
              <div className="absolute inset-x-0 top-3 h-2 rounded-full bg-line-2" />
              <motion.div className="absolute top-3 h-2 rounded-full" style={{ background: "linear-gradient(90deg,var(--color-bid),var(--color-ask))" }} initial={{ left: "50%", right: "50%" }} animate={{ left: at(lo), right: `calc(100% - ${at(hi)})` }} transition={{ type: "spring", stiffness: 90, damping: 16 }} />
              {rec.tiers.map((t) => <motion.span key={t.key} className={cn("absolute top-0 h-8 w-2.5 -translate-x-1/2 rounded-[4px] ring-4 ring-surface", selected === t.priceCents ? "bg-ink" : "bg-faint")} initial={{ left: "50%" }} animate={{ left: at(t.priceCents), scaleY: selected === t.priceCents ? 1.15 : 0.75 }} transition={{ type: "spring", stiffness: 120, damping: 14 }} />)}
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-3">
              {rec.tiers.map((t) => { const on = selected === t.priceCents; return (
                <button key={t.key} type="button" onClick={() => onPick(t.priceCents, rec)} aria-pressed={on} className={cn("group rounded-[16px] p-4 text-left transition-[background,color,transform] duration-300 active:scale-y-95", on ? "bg-ink text-white" : "bg-paper hover:-translate-y-1")}>
                  <span className="block text-[13.5px] font-semibold">{TIER[t.key]}</span>
                  <span className="display num mt-1.5 block text-[32px]">{usd(t.priceCents)}</span>
                  <span className={cn("num mt-2 block text-[13px]", on ? "text-white/80" : "text-ink-2")}>You receive about {usd(t.netCents)}</span>
                  <span className={cn("num block text-[13px]", on ? "text-white/80" : "text-ink-2")}>About {t.days[0]} to {t.days[1]} days</span>
                </button>); })}
            </div>
            <p className="mt-4 text-[13px] leading-relaxed text-ink-2">Source: {rec.sourceLabel ?? "None"}, {rec.sampleSize} data point{rec.sampleSize === 1 ? "" : "s"}{rec.newestAt ? `, newest ${timeAgo(rec.newestAt)}` : ""}. {rec.daysBasis === "sales" ? "Time to sell comes from completed sales." : "Time to sell is a rule of thumb, not measured."} Proceeds are after the fee{typeof rec.feeRate === "number" ? "" : `, ${describeFee(rec.feeRate)}`}.</p>
            {rec.factors.length > 0 && <>
              <button type="button" onClick={() => setWhy(!why)} aria-expanded={why} className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-bold">What went into this<ChevronDown className={cn("size-4 transition-transform duration-300", why && "rotate-180")} strokeWidth={3} /></button>
              <Reveal show={why}><dl className="mt-2 divide-y divide-line">{rec.factors.map((f) => <div key={f.label} className="grid grid-cols-[1fr_auto] gap-x-4 py-2.5 text-[13.5px]"><dt className="font-semibold">{f.label}</dt><dd className="num font-bold">{f.effectPct == null ? "" : `${f.effectPct > 0 ? "+" : ""}${f.effectPct}%`}</dd><dd className="col-span-2 text-ink-2">{f.detail}</dd></div>)}</dl></Reveal>
            </>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
