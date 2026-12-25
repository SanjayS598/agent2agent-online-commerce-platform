"use client";
import { useState } from "react";
import { Odometer } from "@/components/motion";
import { Switch } from "@/components/ui";
import { usd } from "@/lib/client/api";

export interface ProOffer { pct: number; month: number; year: number; paysOffAt: number }
/** Pro's price on the pricing page. The switch shows what it costs someone who brings their own AI. */
export function ProPrice({ ours, own, tier, over, days }: { ours: ProOffer; own: ProOffer; tier: string; over: number; days: number }) {
  const [mine, setMine] = useState(false), o = mine ? own : ours;
  return (
    <>
      <p className="num mt-5 flex items-end gap-3"><span className="display text-[64px] sm:text-[80px]"><Odometer value={`${o.pct}%`} /></span><span className="pb-1 text-[15.5px] font-semibold leading-snug text-white/80">of the first {tier}, then {over}%,<br />plus {usd(o.month)} a month<br />or {usd(o.year)} a year</span></p>
      <div className="mt-4 border-y border-white/20"><Switch checked={mine} onCheckedChange={setMine} label="I bring my own AI" description={<span className="text-white/80">{own.month * 2 === ours.month ? "Half price" : `${usd(ours.month - own.month)} off each month`}, since we don&apos;t pay for it.</span>} /></div>
      <p className="mb-8 mt-5 max-w-[44ch] flex-1 text-[16px] leading-relaxed text-white/85">For people who sell often.{days > 0 && ` Free for your first ${days} days.`} Pays for itself after {o.paysOffAt} sales a month of {tier} or more.</p>
    </>
  );
}
