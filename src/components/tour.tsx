"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui";

export interface TourStep { target: string; title: string; body: string }

const PAD = 8;
const GAP = 14;
const CARD_W = 340;

/**
 * Spotlight walkthrough. Highlights one element at a time (by data-tour attribute) and explains it.
 * Steps whose element isn't on screen (e.g. sidebar on mobile) show as a centred card instead.
 */
export function Tour({ steps, show }: { steps: TourStep[]; show: boolean }) {
  const [open, setOpen] = useState(show);
  const [mounted, setMounted] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(200);
  useLayoutEffect(() => { if (cardRef.current) setCardH(cardRef.current.offsetHeight); });
  useEffect(() => setMounted(true), []);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = steps[i];

  const measure = useCallback(() => {
    const el = step && document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    const r = el?.getBoundingClientRect();
    setRect(r && r.width > 0 && r.height > 0 ? r : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (el && el.getBoundingClientRect().width > 0) el.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = setTimeout(measure, 320);
    measure();
    return () => clearTimeout(t);
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure); window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [open, measure]);

  const finish = useCallback(() => {
    setOpen(false);
    void fetch("/api/tour", { method: "POST" }).catch(() => {});
    // Drop ?tour=1 so a reload doesn't restart the tour.
    if (new URLSearchParams(location.search).has("tour")) window.history.replaceState(null, "", location.pathname);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); if (i < steps.length - 1) setI(i + 1); else finish(); }
      if (e.key === "ArrowLeft" && i > 0) setI(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, i, steps.length, finish]);

  if (!mounted || !open || !step) return null;

  const vw = window.innerWidth, vh = window.innerHeight;
  const cardLeft = rect ? Math.min(Math.max(12, rect.left), vw - Math.min(CARD_W, vw - 24) - 12) : (vw - Math.min(CARD_W, vw - 24)) / 2;
  const below = rect ? rect.bottom + PAD + GAP + cardH < vh || rect.top - PAD - GAP - cardH < 12 : false;
  const cardTop = rect ? (below ? Math.min(rect.bottom + PAD + GAP, vh - cardH - 12) : rect.top - PAD - GAP - cardH) : (vh - cardH) / 2;

  return createPortal(
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <motion.div aria-hidden className="pointer-events-none absolute rounded-[18px] ring-4 ring-white"
          initial={false} animate={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
          transition={{ type: "spring", stiffness: 190, damping: 19 }} style={{ boxShadow: "0 0 0 9999px rgba(10,10,12,.55)" }} />
      ) : <div aria-hidden className="absolute inset-0 bg-[rgba(10,10,12,.55)]" />}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
      <AnimatePresence mode="wait">
        <motion.div ref={cardRef} key={i} initial={{ opacity: 0, x: 60, skewX: -5 }} animate={{ opacity: 1, x: 0, skewX: 0 }} exit={{ opacity: 0, x: -60, skewX: 5 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="absolute rounded-[26px] bg-paper p-6 shadow-[0_24px_64px_-16px_rgba(0,0,0,.45)]" style={{ left: cardLeft, top: cardTop, width: Math.min(CARD_W, vw - 24) }}>
          <p className="num text-[13px] font-semibold text-ink-2">{i + 1} of {steps.length}</p>
          <h2 id="tour-title" className="wide mt-1 text-[24px] font-bold leading-tight">{step.title}</h2>
          <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{step.body}</p>
          <div className="mt-4 flex items-center gap-2">
            <button type="button" onClick={finish} className="text-[13.5px] text-muted hover:text-ink">Skip tour</button>
            <div className="ml-auto flex gap-2">
              {i > 0 && <Button size="sm" variant="ghost" onClick={() => setI(i - 1)}>Back</Button>}
              <Button size="sm" autoFocus onClick={() => (i < steps.length - 1 ? setI(i + 1) : finish())}>{i < steps.length - 1 ? "Next" : "Got it"}</Button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>,
    document.body,
  );
}
