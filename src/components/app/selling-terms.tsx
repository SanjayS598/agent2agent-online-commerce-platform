"use client";
import { AnimatePresence, motion } from "motion/react";
import { Field, Input, Select, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";

export type SaleStrategy = "max_price" | "balanced" | "quick" | "deadline" | "fixed";
export interface Terms { strategy: SaleStrategy; deadline: string; autoSell: boolean; allowAutoReduce: boolean; everyHours: number; stepPct: number; maxReductionPct: number; allowShippingNegotiation: boolean; comparableRequiresApproval: boolean }
export const DEFAULT_TERMS: Terms = { strategy: "balanced", deadline: "", autoSell: false, allowAutoReduce: false, everyHours: 168, stepPct: 5, maxReductionPct: 15, allowShippingNegotiation: false, comparableRequiresApproval: true };
export const termsBody = (t: Terms) => ({
  strategy: t.strategy, deadlineAt: t.strategy === "deadline" && t.deadline ? new Date(`${t.deadline}T23:59:00`).toISOString() : null, autoSell: t.autoSell, allowAutoReduce: t.allowAutoReduce,
  autoReduce: t.allowAutoReduce ? { every_hours: t.everyHours, step_pct: t.stepPct } : null, maxReductionPct: t.maxReductionPct, allowShippingNegotiation: t.allowShippingNegotiation, comparableRequiresApproval: t.comparableRequiresApproval,
});

// Each strategy drawn as the path its asking price takes over time.
const STRATEGIES: { v: SaleStrategy; label: string; body: string; path: string }[] = [
  { v: "max_price", label: "Maximize value", body: "Holds firm and waits for the right buyer.", path: "M4 10 C40 10 60 12 84 15" },
  { v: "balanced", label: "Balanced", body: "Fair price in reasonable time.", path: "M4 9 C36 10 56 20 84 24" },
  { v: "quick", label: "Quick sale", body: "Moves toward buyers fast.", path: "M4 8 C18 24 36 31 84 33" },
  { v: "deadline", label: "Deadline sale", body: "Softens as your date gets close.", path: "M4 9 C50 9 66 14 84 34" },
  { v: "fixed", label: "Fixed price", body: "No haggling at all.", path: "M4 20 L84 20" },
];

/** How the selling agent behaves. Used when creating a listing and when changing one. */
export function SellingTerms({ value: t, onChange, ships = true }: { value: Terms; onChange: (t: Terms) => void; ships?: boolean }) {
  const set = <K extends keyof Terms>(k: K, v: Terms[K]) => onChange({ ...t, [k]: v });
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" role="radiogroup" aria-label="Selling strategy">
        {STRATEGIES.map((s) => { const on = t.strategy === s.v; return (
          <button key={s.v} type="button" role="radio" aria-checked={on} onClick={() => set("strategy", s.v)} className={cn("group rounded-[18px] p-4 flex flex-col items-stretch justify-start text-left transition-[background,color,border-radius] duration-300", on ? "rounded-[18px_34px_18px_34px] bg-ink text-white" : "bg-surface hover:bg-line")}>
            <svg viewBox="0 0 88 40" className="mb-3 h-9 w-full" fill="none" aria-hidden>
              <path d={s.path} stroke={on ? "rgba(255,255,255,.25)" : "var(--color-line-2)"} strokeWidth="4" strokeLinecap="round" />
              {on && <motion.path d={s.path} stroke="var(--color-ask)" strokeWidth="5" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />}
            </svg>
            <span className="block text-[14.5px] font-bold leading-tight">{s.label}</span><span className={cn("mt-1 block text-[12.5px] leading-snug", on ? "text-white/75" : "text-ink-2")}>{s.body}</span>
          </button>); })}
      </div>
      <Reveal show={t.strategy === "deadline"}><Field label="Sold by" className="max-w-[240px]"><Input type="date" value={t.deadline} min={new Date(Date.now() + 864e5).toISOString().slice(0, 10)} onChange={(e) => set("deadline", e.target.value)} /></Field></Reveal>
      <div className="divide-y-2 divide-line border-y-2 border-line">
        <Switch checked={t.autoSell} onCheckedChange={(v) => set("autoSell", v)} label="Accept good offers without asking me" description="Only at or above your minimum, and only if your agent is allowed to sell on its own in Settings." />
        {t.strategy !== "fixed" && <div>
          <Switch checked={t.allowAutoReduce} onCheckedChange={(v) => set("allowAutoReduce", v)} label="Lower the price automatically" description="On the schedule you choose. Never below your minimum." />
          <Reveal show={t.allowAutoReduce}>
            <div className="grid gap-3 pb-4 sm:grid-cols-3">
              <Field label="Lower it by"><Select value={t.stepPct} onChange={(e) => set("stepPct", +e.target.value)}>{[2, 3, 5, 8, 10].map((v) => <option key={v} value={v}>{v}%</option>)}</Select></Field>
              <Field label="Every"><Select value={t.everyHours} onChange={(e) => set("everyHours", +e.target.value)}><option value={48}>2 days</option><option value={72}>3 days</option><option value={168}>Week</option><option value={336}>2 weeks</option></Select></Field>
              <Field label="Never more in total than"><Select value={t.maxReductionPct} onChange={(e) => set("maxReductionPct", +e.target.value)}>{[5, 10, 15, 20, 30, 40].map((v) => <option key={v} value={v}>{v}% off</option>)}</Select></Field>
            </div>
          </Reveal>
        </div>}
        {ships && t.strategy !== "fixed" && <Switch checked={t.allowShippingNegotiation} onCheckedChange={(v) => set("allowShippingNegotiation", v)} label="Let buyers negotiate shipping" description="Your agent may split or cover shipping to close a deal, as long as you still get your minimum." />}
        <Switch checked={t.comparableRequiresApproval} onCheckedChange={(v) => set("comparableRequiresApproval", v)} label="Ask me when two offers are close" description="You pick between buyers when their offers are nearly equal." />
      </div>
    </div>
  );
}

export function Reveal({ show, children }: { show: boolean; children: React.ReactNode }) {
  return <AnimatePresence initial={false}>{show && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: "spring", bounce: 0.18, duration: 0.45 }} className="overflow-hidden">{children}</motion.div>}</AnimatePresence>;
}
