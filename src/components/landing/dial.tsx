"use client";
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const MODES = [
  { name: "Scout", line: "Looks, and tells you.", does: ["Searches listings", "Values what you own", "Tells you what it found"], cannot: "It never sends an offer." },
  { name: "Negotiate", line: "Haggles, then asks.", does: ["Everything Scout does", "Bargains with several sellers", "Brings you the best deal"], cannot: "Nothing is agreed until you say so." },
  { name: "Autonomous", line: "Closes it, inside your limits.", does: ["Everything Negotiate does", "Agrees and pays by itself", "Arranges delivery"], cannot: "Anything over your limits comes back to you." },
];
/** The autonomy dial, to try before signing up. */
export function Dial() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(1);
  const m = MODES[i];
  return (
    <div>
      <div className="relative grid grid-cols-3" role="radiogroup" aria-label="How much your agent does alone">
        <span className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 rounded-full bg-line" />
        <motion.span className="absolute left-0 top-1/2 h-3 -translate-y-1/2 rounded-full bg-ink" animate={{ width: `${i * 33.33 + 16.67}%` }} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 180, damping: 18 }} />
        {MODES.map((x, k) => <button key={x.name} role="radio" aria-checked={i === k} aria-label={x.name} onClick={() => setI(k)} className="relative z-10 grid h-24 place-items-center"><motion.span className="block rounded-full border-ink" animate={{ width: i === k ? 72 : 28, height: i === k ? 72 : 28, backgroundColor: i === k ? "#000000" : "#ffffff", borderWidth: i === k ? 0 : 6 }} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 15 }} /></button>)}
      </div>
      <div className="grid grid-cols-3 text-center text-[15px] font-bold sm:text-[19px]" aria-hidden>{MODES.map((x, k) => <span key={x.name} className={i === k ? "" : "text-ink-2"}>{x.name}</span>)}</div>
      <div className="mt-10 min-h-[230px]" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={i} initial={reduce ? false : { x: 60, skewX: -6, opacity: 0 }} animate={{ x: 0, skewX: 0, opacity: 1 }} exit={reduce ? undefined : { x: -60, skewX: 6, opacity: 0 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
            <p className="display text-[36px] sm:text-[52px]">{m.line}</p>
            <ul className="snap mt-5 space-y-1.5 text-[17px]">{m.does.map((d) => <li key={d}>{d}</li>)}</ul>
            <p className="mt-4 text-[17px] font-bold text-ask">{m.cannot}</p>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
