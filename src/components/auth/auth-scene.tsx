"use client";
import { useRef } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";

/** Buyer and seller, two halves of the page. The line between them follows your pointer: haggle with it. */
export function AuthScene() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const raw = useMotionValue(50);
  const at = useSpring(raw, { stiffness: 120, damping: 14 });
  const width = useTransform(at, (v) => `${v}%`);
  const price = useTransform(at, (v) => `$${Math.round((560 + v * 4) / 5) * 5}`);
  return (
    <div ref={ref} aria-hidden className="sticky top-3 m-3 hidden h-[calc(100dvh-24px)] overflow-hidden rounded-[40px] bg-ask lg:block"
      onPointerMove={(e) => { if (reduce || !ref.current) return; const b = ref.current.getBoundingClientRect(); raw.set(Math.min(84, Math.max(16, ((e.clientX - b.left) / b.width) * 100))); }} onPointerLeave={() => raw.set(50)}>
      <motion.div className="absolute inset-y-0 left-0 bg-bid" style={{ width }} />
      <p className="display absolute left-9 top-9 text-[56px] text-white xl:text-[72px]">Your agent</p>
      <p className="display absolute bottom-9 right-9 text-[56px] text-white xl:text-[72px]">Their agent</p>
      <motion.div className="absolute top-1/2" style={{ left: width }}><div className="lock num display -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink px-8 py-6 text-[44px] text-white"><motion.span>{price}</motion.span></div></motion.div>
    </div>
  );
}
