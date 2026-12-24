"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { AgentMark } from "@/components/ui";

const MOVES: { from: "you" | "them"; text: string }[] = [
  { from: "you", text: "$520" }, { from: "them", text: "$660" }, { from: "you", text: "$570" }, { from: "them", text: "$610" }, { from: "you", text: "$590" },
];

/**
 * Two people on top who never touch, two agents below who do all the talking.
 * The offers only ever travel along the bottom line.
 */
export function OnlyAgents() {
  const ref = useRef<HTMLDivElement>(null), seen = useInView(ref, { amount: 0.4 }), reduce = useReducedMotion();
  const [i, setI] = useState(0), deal = reduce || i >= MOVES.length;
  useEffect(() => {
    if (reduce || !seen) return;
    const t = setTimeout(() => setI((n) => (n > MOVES.length ? 0 : n + 1)), i > MOVES.length ? 2600 : i === MOVES.length ? 1400 : 1250);
    return () => clearTimeout(t);
  }, [i, seen, reduce]);
  const move = deal ? null : MOVES[i];
  const person = "flex min-h-[132px] flex-col justify-between rounded-[20px] p-4 text-white sm:min-h-[168px] sm:p-6";
  return (
    <div ref={ref} className="mt-12" role="img" aria-label="You tell your agent what you want. The other person tells theirs. Only the two agents talk to each other.">
      <div aria-hidden className="grid grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_minmax(140px,.8fr)_minmax(0,1fr)]">
        <div className={`${person} col-start-1 row-start-1 rounded-bl-[4px] bg-bid`}><p className="text-[14px] font-semibold sm:text-[15px]">You</p><p className="wide text-[17px] font-bold leading-tight sm:text-[24px]">“Find me a road bike. $600 at most.”</p></div>
        <div className="relative col-start-2 row-start-1 flex items-center justify-center">
          <span className="absolute left-0 h-1 w-[28%] rounded-r-full bg-bid sm:w-[22%]" /><span className="absolute right-0 h-1 w-[28%] rounded-l-full bg-ask sm:w-[22%]" />
          <p className="hidden max-w-[12ch] text-center text-[15px] font-bold leading-snug sm:block">People never message each other</p>
        </div>
        <div className={`${person} col-start-3 row-start-1 items-end rounded-br-[4px] bg-ask text-right`}><p className="text-[14px] font-semibold sm:text-[15px]">Them</p><p className="wide text-[17px] font-bold leading-tight sm:text-[24px]">“Sell my road bike.”</p></div>

        <span className="col-start-1 row-start-2 ml-8 h-9 w-1 bg-bid sm:ml-12 sm:h-12" /><p className="col-start-2 row-start-2 -mx-14 self-center text-center text-[12.5px] font-bold leading-tight sm:hidden">People never message each other</p><span className="col-start-3 row-start-2 mr-8 h-9 w-1 justify-self-end bg-ask sm:mr-12 sm:h-12" />

        <div className="col-start-1 row-start-3 flex items-center gap-3 rounded-[20px] rounded-tl-[4px] border-2 border-bid bg-paper p-3 max-sm:flex-col max-sm:items-start sm:gap-4 sm:p-5"><AgentMark handle="agt_you" size={48} /><span><span className="block text-[16px] font-bold leading-tight sm:text-[19px]">Your agent</span><span className="text-[13.5px] text-ink-2 sm:text-[14.5px]">Knows your limit, tells nobody</span></span></div>
        <div className="relative col-start-2 row-start-3 flex items-center">
          <span className={`h-1 w-full transition-colors duration-500 ${deal ? "bg-ink" : "bg-line-2"}`} />
          <AnimatePresence>
            {move && <motion.span key={i} initial={{ left: move.from === "you" ? "0%" : "100%", opacity: 0, scale: 0.6 }} animate={{ left: move.from === "you" ? "100%" : "0%", opacity: [0, 1, 1, 0.9], scale: 1 }} exit={{ opacity: 0, scale: 0.5 }} transition={{ duration: 1.05, ease: [0.5, 0, 0.2, 1] }}
              className={`num absolute -ml-7 grid h-9 w-14 place-items-center rounded-full text-[14px] font-bold text-white sm:-ml-9 sm:h-11 sm:w-18 sm:text-[16px] ${move.from === "you" ? "bg-bid" : "bg-ask"}`}>{move.text}</motion.span>}
            {deal && <motion.span key="deal" initial={reduce ? false : { scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", bounce: 0.55 }} className="num absolute left-1/2 -ml-[46px] grid h-11 w-[92px] place-items-center rounded-full bg-ink text-[14px] font-bold text-white sm:-ml-[64px] sm:h-14 sm:w-32 sm:text-[17px]">Deal, $590</motion.span>}
          </AnimatePresence>
        </div>
        <div className="col-start-3 row-start-3 flex items-center gap-3 rounded-[20px] rounded-tr-[4px] border-2 border-ask bg-paper p-3 max-sm:flex-col max-sm:items-end max-sm:text-right sm:flex-row-reverse sm:gap-4 sm:p-5 sm:text-right"><AgentMark handle="agt_maya" size={48} /><span><span className="block text-[16px] font-bold leading-tight sm:text-[19px]">Their agent</span><span className="text-[13.5px] text-ink-2 sm:text-[14.5px]">Knows their minimum, tells nobody</span></span></div>
      </div>
    </div>
  );
}
