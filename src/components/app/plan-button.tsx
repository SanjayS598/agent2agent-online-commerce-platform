"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { motion, useReducedMotion } from "motion/react";
import { api, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";

type Interval = "year" | "month";
/** `prices` holds only what can be bought right now, best value first. */
export function PlanButton({ paid, trial, canceling, prices }: { paid: boolean; trial: boolean; canceling: boolean; prices: { interval: Interval; cents: number }[] }) {
  const router = useRouter(), reduce = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [interval, setInterval] = useState<Interval>(prices[0]?.interval ?? "month");
  async function act(action: "start" | "cancel" | "keep") {
    setBusy(true);
    try { const r = await api<{ url?: string }>("/api/plan", { body: { action, ...(action === "start" ? { interval } : {}) } }); if (r.url) { location.href = r.url; return; } toast.success(action === "start" ? "Pro is on" : action === "cancel" ? "Pro will end after this period" : "Pro will keep renewing"); router.refresh(); }
    catch { /* the toast says why */ } finally { setBusy(false); }
  }
  if (paid) return canceling ? <Button size="lg" loading={busy} onClick={() => act("keep")}>Keep Pro</Button> : <Button variant="secondary" loading={busy} onClick={() => { if (confirm("Stop renewing Pro? You keep it until the period ends.")) void act("cancel"); }}>Cancel Pro</Button>;
  const year = prices.find((p) => p.interval === "year")?.cents, month = prices.find((p) => p.interval === "month")?.cents;
  return (
    <div className="max-w-[560px]">
      {prices.length > 1 && (
        <div role="radiogroup" aria-label="How to pay for Pro" className="mb-4 grid grid-cols-2 gap-2">
          {prices.map((p) => {
            const on = p.interval === interval;
            return (
              <button key={p.interval} type="button" role="radio" aria-checked={on} onClick={() => setInterval(p.interval)} className={cn("relative flex flex-col items-start justify-start rounded-[16px] border-2 p-4 text-left transition-colors sm:p-5", on ? "border-ink text-white" : "border-line hover:border-line-2")}>
                {on && <motion.span layoutId="pro-interval" className="absolute -inset-0.5 overflow-hidden rounded-[16px] bg-ink" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 30 }}><span className="absolute inset-x-0 bottom-0 flex h-1.5"><span className="flex-1 bg-bid" /><span className="flex-1 bg-ask" /></span></motion.span>}
                <span className="relative block text-[14.5px] font-bold">{p.interval === "year" ? "Pay by year" : "Pay by month"}</span>
                <span className="wide num relative mt-2 block text-[26px] font-bold leading-none sm:text-[32px]">{usd(p.cents)}</span>
                <span className={cn("relative mt-2 block text-[13.5px] font-medium leading-snug", on ? "text-white/80" : "text-ink-2")}>{p.interval === "month" ? "a month" : `a year${month ? `, ${usd(month * 12 - p.cents)} less than paying monthly` : ""}`}</span>
              </button>
            );
          })}
        </div>
      )}
      <Button size="lg" loading={busy} disabled={!prices.length} onClick={() => act("start")}>{trial ? "Keep Pro after the trial" : "Get Pro"}{prices.length ? `, ${interval === "year" ? `${usd(year)} a year` : `${usd(month)} a month`}` : ""}</Button>
    </div>
  );
}
