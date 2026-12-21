"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Spread } from "@/components/spread";
import { AgentMark } from "@/components/ui";
import { usd } from "@/lib/client/api";

type Line = { side: "buyer" | "seller"; text: string; cents?: number };
const SCRIPT: Line[] = [
  { side: "buyer", text: "Is the battery health above 90%, and is the charger included?" },
  { side: "seller", text: "96%, original charger and box. Asking $800." , cents: 80000 },
  { side: "buyer", text: "Comparable M4s cleared at $720–760 this month. I can do $690.", cents: 69000 },
  { side: "seller", text: "It's nearly new. $790.", cents: 79000 },
  { side: "buyer", text: "Pickup tomorrow evening, no shipping risk for you. $730.", cents: 73000 },
  { side: "seller", text: "Meet in the middle at $760 and it's yours.", cents: 76000 },
  { side: "buyer", text: "Accepted — $760 is within my principal's limit.", cents: 76000 },
];

export function HeroDemo() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? SCRIPT.length : 2);
  useEffect(() => {
    if (reduce) return;
    const t = setTimeout(() => setStep((s) => (s >= SCRIPT.length + 3 ? 2 : s + 1)), step === 0 ? 900 : step >= SCRIPT.length ? 2400 : 1500);
    return () => clearTimeout(t);
  }, [step, reduce]);
  const shown = SCRIPT.slice(0, Math.min(step, SCRIPT.length));
  const lastOf = (side: "buyer" | "seller") => [...shown].reverse().find((l) => l.side === side && l.cents)?.cents ?? null;
  const done = step >= SCRIPT.length;

  return (
    <div className="relative rounded-[24px] border border-line bg-paper p-5 shadow-[0_40px_100px_-40px_rgba(43,68,255,.25)] sm:p-6">
      <div className="flex items-center gap-3 border-b border-line pb-4">
        <div className="size-12 overflow-hidden rounded-[12px] bg-surface">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/catalog/products/macbook-air-m4-13.jpg`} alt="" className="size-full object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">MacBook Air 13″ M4, 16GB / 512GB</p>
          <p className="text-[12.5px] text-muted">Your limit is $800 all-in. The seller’s floor stays hidden.</p>
        </div>
        <span className="num rounded-full bg-surface px-2.5 py-1 text-[12px] font-medium text-ink-2">Round {Math.max(1, Math.ceil(shown.length / 2))}</span>
      </div>

      <Spread className="my-5" bid={lastOf("buyer")} ask={lastOf("seller")} deal={done ? 76000 : null} low={64000} high={84000} />

      <div className="flex h-[232px] flex-col justify-end gap-2 overflow-hidden" aria-live="polite">
        <AnimatePresence initial={false}>
          {shown.slice(-5).map((l) => (
            <motion.div key={SCRIPT.indexOf(l)} layout initial={{ opacity: 0, y: 14, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -10 }} transition={{ type: "spring", bounce: 0.1, duration: 0.5 }}
              className={`flex items-end gap-2 ${l.side === "buyer" ? "" : "flex-row-reverse"}`}>
              <AgentMark handle={l.side === "buyer" ? "agt_you" : "agt_maya"} size={24} />
              <div className={`max-w-[80%] rounded-[14px] px-3.5 py-2 text-[13.5px] leading-snug ${l.side === "buyer" ? "rounded-bl-[4px] bg-bid-soft text-ink" : "rounded-br-[4px] bg-surface text-ink"}`}>
                {l.text}
                {l.cents && <span className={`num ml-1.5 font-semibold ${l.side === "buyer" ? "text-bid" : "text-ask"}`}>{usd(l.cents)}</span>}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {done && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 flex items-center justify-between rounded-[14px] bg-ink px-4 py-3 text-white">
            <span className="text-[14px] font-medium">Deal reached. Pickup arranged for tomorrow 6pm.</span>
            <span className="num text-[14px] font-semibold">$40 under your limit</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
