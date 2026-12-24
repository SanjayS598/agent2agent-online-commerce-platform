"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/client/api";

const spring = { type: "spring" as const, stiffness: 120, damping: 14, mass: 0.9 };

/**
 * The spread: bid (buyer) and ask (seller) on one price axis. As the agents concede the
 * markers close in; when they meet, a black deal mark locks them together.
 */
export function Spread({ bid, ask, deal, low, high, className, showLabels = true, compact = false }: {
  bid: number | null; ask: number | null; deal?: number | null; low?: number; high?: number; className?: string; showLabels?: boolean; compact?: boolean;
}) {
  const vals = [bid, ask, deal].filter((v): v is number => v != null);
  if (!vals.length) return <div className={cn("h-2 rounded-full bg-surface", className)} />;
  const lo = low ?? Math.min(...vals) * 0.9;
  const hi = high ?? Math.max(...vals) * 1.06;
  const pct = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo || 1)) * 100))}%`;
  const done = deal != null;
  return (
    <div className={cn("relative", compact ? "h-6" : "h-[60px]", className)}>
      <div className={cn("absolute inset-x-0 rounded-full bg-surface", compact ? "top-2.5 h-1.5" : "top-[30px] h-2")} />
      {bid != null && ask != null && !done && (
        <motion.div className={cn("absolute rounded-full", compact ? "top-2.5 h-1.5" : "top-[30px] h-2")} style={{ background: "repeating-linear-gradient(90deg, var(--color-line-2) 0 4px, transparent 4px 7px)" }}
          initial={false} animate={{ left: pct(Math.min(bid, ask)), width: `calc(${pct(Math.max(bid, ask))} - ${pct(Math.min(bid, ask))})` }} transition={spring} />
      )}
      {!done && bid != null && <Marker side="bid" at={pct(bid)} label={showLabels ? usd(bid) : undefined} compact={compact} />}
      {!done && ask != null && <Marker side="ask" at={pct(ask)} label={showLabels ? usd(ask) : undefined} compact={compact} />}
      {done && (
        <motion.div className="absolute top-0 -translate-x-1/2" initial={{ left: pct(deal!), scale: 0.6, opacity: 0 }} animate={{ left: pct(deal!), scale: 1, opacity: 1 }} transition={{ type: "spring", bounce: 0.45, duration: 0.6 }}>
          {showLabels && !compact && <div className="num mb-1 -translate-y-0.5 whitespace-nowrap rounded-full bg-ink px-2 py-0.5 text-center text-[14px] font-bold text-white">{usd(deal!)}</div>}
          <div className={cn("mx-auto rounded-full bg-ink ring-4 ring-white", compact ? "mt-[5px] size-3.5" : "size-5")} />
        </motion.div>
      )}
    </div>
  );
}

function Marker({ side, at, label, compact }: { side: "bid" | "ask"; at: string; label?: string; compact: boolean }) {
  const color = side === "bid" ? "bg-bid" : "bg-ask";
  const text = side === "bid" ? "text-bid" : "text-ask";
  return (
    <motion.div className="absolute top-0 -translate-x-1/2" initial={{ left: side === "bid" ? "0%" : "100%" }} animate={{ left: at }} transition={spring}>
      {label && !compact && <div className={cn("num mb-1.5 whitespace-nowrap text-center text-[14px] font-bold", text)}>{label}</div>}
      <div className={cn("mx-auto rounded-full ring-[3px] ring-white", color, compact ? "mt-[5px] size-3" : "h-6 w-2.5 rounded-[4px]")} />
    </motion.div>
  );
}

/** Offer history: bid steps up, ask steps down, converging on the deal. */
export function ConvergenceChart({ points, deal, height = 180, className }: { points: { round: number; side: "buyer" | "seller"; cents: number }[]; deal?: number | null; height?: number; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el); return () => ro.disconnect();
  }, [points.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!points.length) return <div className={cn("grid place-items-center rounded-[12px] bg-surface text-[13px] text-muted", className)} style={{ height }}>Waiting for the first offer</div>;
  const W = w, H = height, P = { l: 8, r: 64, t: 16, b: 22 };
  const vals = points.map((p) => p.cents).concat(deal ? [deal] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = Math.max(1, (hi - lo) * 0.18);
  const maxRound = Math.max(...points.map((p) => p.round), 1);
  const x = (r: number) => P.l + (r / maxRound) * (W - P.l - P.r);
  const y = (c: number) => P.t + (1 - (c - (lo - pad)) / (hi - lo + 2 * pad)) * (H - P.t - P.b);
  const series = (side: "buyer" | "seller") => {
    const pts = points.filter((p) => p.side === side).sort((a, b) => a.round - b.round);
    if (!pts.length) return "";
    let d = `M${x(pts[0].round)},${y(pts[0].cents)}`;
    for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].round)} V${y(pts[i].cents)}`;
    return d;
  };
  const last = (side: "buyer" | "seller") => points.filter((p) => p.side === side).sort((a, b) => b.round - a.round)[0];
  const draw = { initial: { pathLength: reduce ? 1 : 0 }, animate: { pathLength: 1 }, transition: { duration: 1.1, ease: [0.22, 1, 0.36, 1] as const } };
  return (
    <div ref={ref} className={cn("w-full", className)}>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block overflow-visible" role="img" aria-label="Offer history chart">
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={P.l} x2={W - P.r} y1={P.t + f * (H - P.t - P.b)} y2={P.t + f * (H - P.t - P.b)} stroke="var(--color-line)" strokeDasharray="2 5" />)}
      <motion.path d={series("buyer")} fill="none" stroke="var(--color-bid)" strokeWidth={5} strokeLinejoin="round" {...draw} key={`b${points.length}`} />
      <motion.path d={series("seller")} fill="none" stroke="var(--color-ask)" strokeWidth={5} strokeLinejoin="round" {...draw} key={`s${points.length}`} />
      {(["buyer", "seller"] as const).map((side) => { const p = last(side); if (!p) return null; return (
        <g key={side}>
          <circle cx={x(p.round)} cy={y(p.cents)} r={7} fill={side === "buyer" ? "var(--color-bid)" : "var(--color-ask)"} stroke="white" strokeWidth={2} />
          {!deal && <text x={x(p.round) + 10} y={y(p.cents) + 4} className="num" fontSize={12} fontWeight={800} fill={side === "buyer" ? "var(--color-bid)" : "var(--color-ask)"}>{usd(p.cents)}</text>}
        </g>); })}
      {deal != null && (
        <motion.g initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: reduce ? 0 : 0.9, type: "spring", bounce: 0.4 }} style={{ transformOrigin: `${x(maxRound)}px ${y(deal)}px` }}>
          <line x1={P.l} x2={x(maxRound)} y1={y(deal)} y2={y(deal)} stroke="#000" strokeDasharray="3 4" strokeWidth={1} />
          <circle cx={x(maxRound)} cy={y(deal)} r={10} fill="#000" stroke="white" strokeWidth={3} />
          <text x={x(maxRound) + 12} y={y(deal) + 4} className="num" fontSize={15} fontWeight={900}>{usd(deal)}</text>
        </motion.g>
      )}
      {Array.from({ length: maxRound + 1 }, (_, r) => <text key={r} x={x(r)} y={H - 4} fontSize={11} textAnchor="middle" fill="var(--color-faint)">{r === 0 ? "" : `Round ${r}`}</text>)}
    </svg>
    </div>
  );
}
