"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUp, Search, Tag } from "lucide-react";
import { Swell } from "@/components/swell";
import { Odometer } from "@/components/motion";
import { askAgent } from "@/components/shell/agent-dock";
import { usd } from "@/lib/client/api";

/** Uses the reader's own clock, not the server's. */
export function Greeting({ name }: { name: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { const h = new Date().getHours(); setText(h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"); }, []);
  return <h1 className="display min-h-[1.84em] text-[34px] sm:min-h-[.92em] sm:text-[46px]">{text ? <Swell text={`${text}, ${name}.`} /> : <span className="sr-only">Hello, {name}.</span>}</h1>;
}

const SIDES = [
  { href: "/missions/new", title: "Find something to buy", body: "Say what you want and the most you'd pay. Your agent finds it and haggles with the seller's agent.", icon: Search, cls: "bg-bid", from: "-60%" },
  { href: "/listings/new", title: "Sell something", body: "Add your photos and details. Your agent answers buyers' agents and handles every offer.", icon: Tag, cls: "bg-ask", from: "60%" },
];
/** Buyer on the left, seller on the right. They slide in and meet; the one you're over pushes the other back. */
export function TwoSides() {
  const reduce = useReducedMotion();
  const [on, setOn] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-1 overflow-hidden rounded-[var(--radius-panel)] sm:h-[188px] sm:flex-row" onPointerLeave={() => setOn(null)}>
      {SIDES.map((s, i) => (
        <motion.div key={s.href} className={`relative min-w-0 shrink-0 basis-auto overflow-hidden sm:shrink sm:basis-0 ${s.cls}`} initial={reduce ? false : { x: s.from, opacity: 0 }} animate={{ x: 0, opacity: 1, flexGrow: on === null ? 1 : on === i ? 1.5 : 0.8 }} transition={{ type: "spring", stiffness: 170, damping: 21 }} onPointerEnter={(e) => e.pointerType === "mouse" && setOn(i)}>
          <Link href={s.href} className="group flex h-full min-h-[160px] flex-col justify-between gap-5 p-5 text-white outline-offset-[-6px] focus-visible:outline-white sm:p-7">
            <motion.span animate={{ scale: on === i ? 1.35 : 1, rotate: on === i ? -14 : 0 }} transition={{ type: "spring", bounce: 0.6 }} className="w-fit"><s.icon className="size-7" strokeWidth={2.8} /></motion.span>
            <span><span className="display block text-[25px] sm:text-[29px]">{s.title}</span><span className="mt-2.5 block max-w-[44ch] text-[14.5px] font-medium leading-snug text-white/90">{s.body}</span></span>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}

export function AskBar({ agentName }: { agentName: string }) {
  const [t, setT] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); askAgent(t.trim() || undefined); setT(""); }} className="flex items-center gap-2 rounded-[14px] border-2 border-line-2 bg-paper p-1.5 pl-4 transition-[border,box-shadow] duration-300 focus-within:border-ink focus-within:shadow-[-8px_0_0_-2px_var(--color-bid),8px_0_0_-2px_var(--color-ask)]">
      <input value={t} onChange={(e) => setT(e.target.value)} aria-label={`Ask ${agentName}`} placeholder="Or just tell it: find me a PS5 under $400" className="h-10 min-w-0 flex-1 bg-transparent text-[16px] font-medium placeholder:font-normal placeholder:text-muted focus:outline-none" />
      <button className="meet grid size-10 shrink-0 place-items-center rounded-[12px] bg-ink text-white" aria-label="Ask"><ArrowUp className="size-5" strokeWidth={2.8} /></button>
    </form>
  );
}

export function Figures({ items }: { items: { label: string; value: number; money?: boolean; href: string }[] }) {
  return (
    <dl className="grid divide-line overflow-hidden rounded-[var(--radius-panel)] border border-line max-sm:divide-y sm:grid-cols-3 sm:divide-x">
      {items.map((f) => (
        <Link key={f.label} href={f.href} className="group block p-5 transition-colors hover:bg-surface sm:p-6">
          <dt className="text-[14px] font-semibold text-ink-2"><span className="meet-line">{f.label}</span></dt>
          <dd className="display mt-2 text-[34px] leading-none lg:text-[40px]"><Odometer value={f.money ? usd(f.value) : String(f.value)} /></dd>
        </Link>
      ))}
    </dl>
  );
}
