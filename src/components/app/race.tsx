"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { Crown } from "lucide-react";
import { usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import type { NegRow } from "./negotiation-row";

const OPEN = ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"];
const LABEL: Record<string, string> = { INITIATED: "Opening", ACTIVE: "Negotiating", OFFER_PENDING: "Offer on the table", CONDITIONALLY_ACCEPTED: "Holding the best offer", ACCEPTED: "Won", WITHDRAWN: "Stood down", REJECTED: "No deal", EXPIRED: "Ran out of time", CANCELED: "Canceled" };

/** Every seller the agent is talking to for one mission, on one price track, against one limit. */
export function Race({ rows, limitCents }: { rows: NegRow[]; limitCents: number }) {
  const reduce = useReducedMotion();
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 80, damping: 17 };
  const cents = rows.flatMap((r) => [r.bid, r.ask, r.deal]).filter((x): x is number => !!x);
  const lo = Math.min(limitCents, ...cents) * 0.94, hi = Math.max(limitCents, ...cents) * 1.03;
  const at = (c: number) => ((c - lo) / (hi - lo)) * 100;
  const now = (r: NegRow) => r.deal ?? r.ask;
  const sorted = [...rows].sort((a, b) => Number(b.status === "ACCEPTED") - Number(a.status === "ACCEPTED") || Number(OPEN.includes(b.status)) - Number(OPEN.includes(a.status)) || (now(a) ?? 9e9) - (now(b) ?? 9e9));
  return (
    <div className="relative rounded-[var(--radius-panel)] bg-surface p-4 sm:p-6">
      <div className="mb-3 flex items-center justify-between text-[13.5px] font-semibold text-ink-2"><span>{rows.length} seller{rows.length > 1 ? "s" : ""}, one budget</span><span className="num">Your limit {usd(limitCents)} all-in</span></div>
      <ul className="space-y-1.5">
        {sorted.map((r) => {
          const open = OPEN.includes(r.status), won = r.status === "ACCEPTED", price = now(r), under = price !== null ? limitCents - price : null;
          return (
            <motion.li layout key={r.id} transition={{ type: "spring", stiffness: 220, damping: 26 }}>
              <Link href={`/negotiations/${r.id}`} className={cn("group grid gap-x-5 gap-y-3 rounded-[14px] px-4 py-4 transition-colors sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_100px] sm:items-center", won ? "bg-ink text-white" : open ? "bg-paper" : "opacity-60 hover:opacity-100")}>
                <span className="min-w-0"><span className="flex items-start gap-2 text-[15.5px] font-bold leading-snug">{won && <motion.span initial={{ y: -26, rotate: -40, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} transition={{ type: "spring", bounce: 0.6 }}><Crown className="mt-0.5 size-4 fill-white" /></motion.span>}<span className="line-clamp-2">{r.title}</span></span><span className={cn("mt-1 flex items-center gap-2 text-[13px] font-medium", won ? "text-white/80" : "text-ink-2")}>{open && !r.paused && <span className="live-dot" />}<span>{r.paused ? "Paused" : LABEL[r.status] ?? r.status}{open && <span className="num">, round {r.round}</span>}</span></span></span>
                <span className="relative block h-7" aria-hidden>
                  <span className={cn("absolute inset-x-0 top-3 h-1.5 rounded-full", won ? "bg-white/20" : "bg-line")} />
                  <span className={cn("absolute -bottom-1 -top-1 w-0.5", won ? "bg-white/60" : "bg-ink")} style={{ left: `${at(limitCents)}%` }} />
                  {r.bid !== null && !won && <motion.span className="absolute top-0 h-7 w-2.5 -translate-x-1/2 rounded-[4px] bg-bid" initial={{ left: "0%" }} animate={{ left: `${at(r.bid)}%` }} transition={spring} />}
                  {r.ask !== null && !won && <motion.span className="absolute top-0 h-7 w-2.5 -translate-x-1/2 rounded-[4px] bg-ask" initial={{ left: "100%" }} animate={{ left: `${at(r.ask)}%` }} transition={spring} />}
                  {won && r.deal !== null && <motion.span className="absolute top-0 size-7 -translate-x-1/2 rounded-full bg-white" initial={{ scale: 0, left: `${at(r.deal)}%` }} animate={{ scale: [0, 1.5, 1], left: `${at(r.deal)}%` }} transition={{ duration: 0.6 }} />}
                </span>
                <span className="num flex items-baseline justify-between gap-3 sm:block sm:text-right"><span className="wide block text-[20px] font-bold leading-tight">{usd(price)}</span>{under !== null && <span className={cn("block text-[13px] font-semibold", won ? "text-white/80" : under >= 0 ? "text-good" : "text-ink-2")}>{usd(Math.abs(under))} {under >= 0 ? "under" : "over"}</span>}</span>
              </Link>
            </motion.li>
          );
        })}
      </ul>
      <p className="mt-4 text-[13px] leading-relaxed text-ink-2">Prices are before tax and shipping; your agent checks the full total before agreeing. Your agent buys one, and the rest stand down.</p>
    </div>
  );
}
