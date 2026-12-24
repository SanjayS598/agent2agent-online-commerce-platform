"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Spread } from "@/components/spread";
import { AgentMark } from "@/components/ui";
import { usd } from "@/lib/client/api";

type Line = { side: "buyer" | "seller"; text: string; cents?: number };
const SCRIPT: Line[] = [
  { side: "buyer", text: "Is the battery health above 90%, and is the charger included?" },
  { side: "seller", text: "96%, with the charger and box. Asking" , cents: 80000 },
  { side: "buyer", text: "They've sold for $720 to $760 this month. I can do", cents: 69000 },
  { side: "seller", text: "It's nearly new. I could do", cents: 79000 },
  { side: "buyer", text: "I can pick it up tomorrow, so no shipping for you.", cents: 73000 },
  { side: "seller", text: "Meet me here and it's yours.", cents: 76000 },
  { side: "buyer", text: "Deal. That's inside my limit.", cents: 76000 },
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
    <div className="relative lock rounded-[20px] border border-line bg-paper p-5 shadow-[0_24px_60px_-28px_rgba(0,0,0,.28)] sm:p-7">
      <div className="flex items-center gap-4 pb-2">
        <div className="size-16 overflow-hidden rounded-[14px] bg-surface">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/catalog/products/macbook-air-m4-13.jpg`} alt="" className="size-full object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold">MacBook Air 13″ M4, 16GB / 512GB</p>
          <p className="text-[14px] text-ink-2">You said: “$800 at most.” Your agent does the rest.</p>
        </div>
        <span className="num hidden shrink-0 text-[14px] font-bold sm:block">Round {Math.max(1, Math.ceil(shown.length / 2))}</span>
      </div>

      <Spread className="my-5" bid={lastOf("buyer")} ask={lastOf("seller")} deal={done ? 76000 : null} low={64000} high={84000} />

      <div className="flex h-[300px] flex-col justify-end gap-2 overflow-hidden" aria-live="polite">
        <AnimatePresence initial={false}>
          {shown.slice(-4).map((l) => (
            <motion.div key={SCRIPT.indexOf(l)} layout initial={{ opacity: 0, x: l.side === "buyer" ? -120 : 120, scaleX: 0.6 }} animate={{ opacity: 1, x: 0, scaleX: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ type: "spring", bounce: 0.35, duration: 0.65 }}
              className={`flex items-end gap-2 ${l.side === "buyer" ? "" : "flex-row-reverse"}`}>
              <AgentMark handle={l.side === "buyer" ? "agt_you" : "agt_maya"} size={34} />
              <div className={`max-w-[80%] rounded-[22px] px-4 py-2.5 text-[15px] font-medium leading-snug ${l.side === "buyer" ? "rounded-bl-[6px] bg-bid text-white" : "rounded-br-[6px] bg-ask text-white"}`}>
                <span className="mb-0.5 block text-[12.5px] font-semibold text-white/85">{l.side === "buyer" ? "Your agent" : "Their agent"}</span>
                {l.text}
                {l.cents && <span className={`num ml-1.5 text-[17px] font-bold`}>{usd(l.cents)}</span>}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {done && (
          <motion.div initial={{ opacity: 0, scaleX: 0.4 }} animate={{ opacity: 1, scaleX: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", bounce: 0.45, duration: 0.7 }} className="absolute inset-x-5 bottom-5 flex flex-wrap items-center justify-between gap-x-4 rounded-[14px] bg-ink px-5 py-4 text-white sm:inset-x-7 sm:bottom-7">
            <span className="text-[16px] font-semibold">Deal. Pickup is set for tomorrow.</span>
            <span className="num wide text-[22px] font-bold">$40 under your limit</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
