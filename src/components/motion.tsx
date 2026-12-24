"use client";
import { useEffect, useRef, useState } from "react";
import { animate, motion, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, useVelocity } from "motion/react";
import { cn } from "@/lib/cn";
import { MARK_PATHS } from "@/components/brand-mark";

/** Digits that roll to their new value, each on its own drum. */
export function Odometer({ value, className }: { value: string; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const chars = [...value];
  return (
    <span ref={ref} className={cn("num inline-flex", className)}>
      <span className="sr-only">{value}</span>
      {chars.map((c, i) => {
        const key = chars.length - i; // anchored to the right, so units stay units when the length changes
        return /\d/.test(c) ? (
          <span key={key} aria-hidden className="relative inline-block h-[1em] overflow-hidden leading-none">
            <span className="invisible">0</span>
            <motion.span className="absolute inset-x-0 top-0 flex flex-col" initial={{ y: reduce ? `-${+c}em` : "0em" }} animate={{ y: seen || reduce ? `-${+c}em` : "0em" }} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 90, damping: 16, delay: i * 0.05 }}>
              {Array.from({ length: 10 }, (_, d) => <span key={d} className="block h-[1em] text-center leading-none">{d}</span>)}
            </motion.span>
          </span>
        ) : <span key={`${key}${c}`} aria-hidden className="leading-none">{c}</span>;
      })}
    </span>
  );
}

/** A headline whose letters thicken and lean to the buyer or seller colour as the pointer moves between them. */
export function MagnetHeadline({ lines, className }: { lines: string[]; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || !matchMedia("(hover: hover)").matches) return;
    const letters = [...el.querySelectorAll<HTMLElement>("[data-l]")];
    let spots: { x: number; y: number }[] = [], raf = 0, mx = 0, my = 0;
    const measure = () => { const b = el.getBoundingClientRect(); spots = letters.map((l) => ({ x: l.offsetLeft + l.offsetWidth / 2, y: l.offsetTop + l.offsetHeight / 2 })); return b; };
    const paint = () => {
      raf = 0;
      const b = el.getBoundingClientRect();
      letters.forEach((l, i) => {
        const dx = spots[i].x - (mx - b.left), dy = spots[i].y - (my - b.top), k = Math.max(0, 1 - Math.hypot(dx, dy * 1.2) / 190);
        l.style.transform = k ? `translateY(${-k * 9}px) scale(${1 + k * 0.14}, ${1 + k * 0.24})` : "";
        l.style.color = k > 0.12 ? (dx < 0 ? "var(--color-bid)" : "var(--color-ask)") : "";
      });
    };
    const move = (e: PointerEvent) => { mx = e.clientX; my = e.clientY; if (!raf) raf = requestAnimationFrame(paint); };
    measure(); void document.fonts?.ready.then(measure);
    window.addEventListener("pointermove", move, { passive: true }); window.addEventListener("resize", measure);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("resize", measure); if (raf) cancelAnimationFrame(raf); };
  }, [reduce]);
  return (
    <h1 ref={ref} className={cn("display relative", className)} aria-label={lines.join(" ")}>
      {lines.map((line, r) => (
        <motion.span key={line} aria-hidden className="block" initial={reduce ? false : { x: r % 2 ? "38%" : "-38%", opacity: 0, scaleX: 0.7 }} animate={{ x: 0, opacity: 1, scaleX: 1 }} transition={{ type: "spring", stiffness: 120, damping: 17, delay: 0.05 + r * 0.09 }}>
          {line.split(" ").map((w, wi) => <span key={wi} className="inline-block whitespace-nowrap">{[...w].map((c, i) => <span key={i} data-l className="inline-block origin-bottom transition-[transform,color] duration-200 ease-out">{c}</span>)}{wi < line.split(" ").length - 1 && <span>&nbsp;</span>}</span>)}
        </motion.span>
      ))}
    </h1>
  );
}

/** Oversized words that travel with the scroll: faster when you scroll faster, leaning into the direction. */
export function ScrollBand({ words, reverse = false, className }: { words: string[]; reverse?: boolean; className?: string }) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const v = useSpring(useVelocity(scrollY), { damping: 50, stiffness: 300 });
  const skew = useTransform(v, [-2400, 2400], reverse ? [9, -9] : [-9, 9], { clamp: true });
  return (
    <div className={cn("overflow-hidden whitespace-nowrap", className)} aria-hidden>
      <motion.div style={reduce ? undefined : { skewX: skew }}>
        <div className={cn("marquee inline-flex", reverse && "marquee-rev")} style={{ "--speed": `${words.length * 5}s` } as React.CSSProperties}>
          {[0, 1].map((k) => <span key={k} className="inline-flex">{words.map((w) => <span key={w} className="px-[0.18em]">{w}</span>)}</span>)}
        </div>
      </motion.div>
    </div>
  );
}

/** Two halves that slide together as the section scrolls into view. */
export function Close({ from, children, className }: { from: "left" | "right"; children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 1.05", "start 0.55"] });
  const p = useSpring(scrollYProgress, { stiffness: 160, damping: 26 });
  const x = useTransform(p, [0, 1], [from === "left" ? -110 : 110, 0]);
  const rotate = useTransform(p, [0, 1], [from === "left" ? -2.5 : 2.5, 0]);
  return <div ref={ref} className={className}><motion.div className="h-full" style={reduce ? undefined : { x, rotate }}>{children}</motion.div></div>;
}

/** A burst when a deal closes: blue and pink pieces fly in, collide, and scatter. Plays once per deal, per browser. */
export function DealBurst({ id }: { id: string }) {
  const reduce = useReducedMotion();
  const [on, setOn] = useState(false);
  useEffect(() => { try { const k = `burst:${id}`; if (!localStorage.getItem(k)) { localStorage.setItem(k, "1"); setOn(true); const t = setTimeout(() => setOn(false), 1900); return () => clearTimeout(t); } } catch { /* private mode */ } }, [id]);
  if (!on || reduce) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-visible" aria-hidden>
      {Array.from({ length: 26 }, (_, i) => {
        const left = i % 2 === 0, a = (i / 26) * Math.PI * 2 + i, d = 110 + ((i * 47) % 130);
        return <motion.span key={i} className={cn("absolute left-1/2 top-1/2 h-4 w-1.5 rounded-[3px]", i % 5 === 4 ? "bg-ink" : left ? "bg-bid" : "bg-ask")}
          initial={{ x: left ? -420 : 420, y: ((i * 13) % 40) - 20, rotate: 90, opacity: 0 }}
          animate={{ x: [left ? -420 : 420, 0, Math.cos(a) * d], y: [((i * 13) % 40) - 20, 0, Math.sin(a) * d], rotate: [90, 90, (i * 73) % 360], opacity: [0, 1, 0], scale: [1, 1, 0.5] }} transition={{ duration: 1.6, times: [0, 0.34, 1], ease: ["easeIn", "easeOut"], delay: (i % 7) * 0.02 }} />;
      })}
    </div>
  );
}

/** The mark assembling itself. */
export function MarkLoader({ size = 44, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} role="status" aria-label="Loading">
      <path className="mark-l" d={MARK_PATHS.left} stroke="var(--color-bid)" strokeWidth="4.6" strokeLinecap="round" />
      <path className="mark-r" d={MARK_PATHS.right} stroke="var(--color-ask)" strokeWidth="4.6" strokeLinecap="round" />
      <circle className="mark-d" {...MARK_PATHS.dot} fill="currentColor" />
    </svg>
  );
}

/** Two dots that look for each other: the picture behind an empty page. */
export function Seekers({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const loop = { duration: 5, repeat: Infinity, ease: "easeInOut" as const };
  return (
    <svg viewBox="0 0 160 60" className={cn("h-[60px] w-40", className)} aria-hidden fill="none">
      <path d="M12 30 Q46 4 80 30 T148 30" stroke="var(--color-line-2)" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" />
      <motion.circle r="8" fill="var(--color-bid)" cx={12} cy={30} animate={reduce ? undefined : { cx: [12, 46, 70, 46, 12], cy: [30, 15, 26, 15, 30] }} transition={loop} />
      <motion.circle r="8" fill="var(--color-ask)" cx={148} cy={30} animate={reduce ? undefined : { cx: [148, 114, 90, 114, 148], cy: [30, 45, 34, 45, 30] }} transition={loop} />
    </svg>
  );
}

/** Counts a cents amount up on first sight. For figures inside running text, where drums would jump the line. */
export function useCountUp(to: number) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(reduce ? to : 0);
  const [n, setN] = useState(reduce ? to : 0);
  useEffect(() => { const c = animate(mv, to, { duration: reduce ? 0 : 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setN(Math.round(v)) }); return () => c.stop(); }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  return n;
}
