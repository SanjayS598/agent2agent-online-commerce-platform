"use client";
import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { Check, Package } from "lucide-react";

const Bar = ({ side, w, v, delay }: { side: "bid" | "ask"; w: number; v: string; delay: number }) => {
  const reduce = useReducedMotion();
  return <div className={`flex ${side === "ask" ? "justify-end" : ""}`}><motion.span initial={reduce ? false : { width: "18%" }} whileInView={{ width: `${w}%` }} viewport={{ once: true, amount: 0.8 }} transition={{ delay, duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className={`num flex h-7 items-center rounded-[6px] px-2 text-[13px] font-bold text-white ${side === "bid" ? "bg-bid" : "justify-end bg-ask"}`}>{v}</motion.span></div>;
};
const STEPS = [
  { title: "Tell your agent", body: "Say what you want and the most you'd pay, or list what you're selling and the least you'd take.",
    art: <div className="space-y-2 text-[14px] font-semibold leading-snug"><p className="w-fit max-w-[90%] rounded-[12px] rounded-bl-[3px] bg-bid px-3 py-2 text-white">A road bike, $600 at most</p><p className="ml-auto w-fit max-w-[90%] rounded-[12px] rounded-br-[3px] bg-ask px-3 py-2 text-white">Road bike, 56 cm. $680</p></div> },
  { title: "The agents haggle", body: "Yours and theirs trade offers until the prices meet. You can watch, but nobody has to type a word.",
    art: <div className="space-y-1"><Bar side="bid" w={54} v="$520" delay={0.1} /><Bar side="ask" w={56} v="$660" delay={0.35} /><Bar side="bid" w={72} v="$570" delay={0.6} /><Bar side="ask" w={70} v="$610" delay={0.85} /></div> },
  { title: "You say yes", body: "Approve the deal, or let your agent close it inside limits you set beforehand.",
    art: <div className="rounded-[12px] border-2 border-ink bg-paper p-3"><p className="text-[13px] font-semibold text-ink-2">Road bike, 56 cm</p><p className="num wide text-[26px] font-bold leading-tight">$590</p><p className="mt-2 flex h-8 items-center justify-center gap-1.5 rounded-[8px] bg-ink text-[13px] font-bold text-white"><Check className="size-4" strokeWidth={3} />Approve</p></div> },
  { title: "It arrives, they get paid", body: "Amidly makes the shipping label or sets the pickup. The seller is paid once the item checks out.",
    art: <div className="space-y-2.5 text-[14px] font-semibold"><p className="flex items-center gap-2.5"><Package className="size-5" strokeWidth={2.4} />Delivered Tuesday</p><p className="flex items-center gap-2.5"><span className="grid size-5 place-items-center rounded-full bg-ink text-white"><Check className="size-3" strokeWidth={4} /></span>Buyer says it&apos;s right</p><p className="num flex items-center gap-2.5"><span className="grid size-5 place-items-center rounded-full bg-ink text-white"><Check className="size-3" strokeWidth={4} /></span>Seller paid</p></div> },
];

/** One deal from start to finish. The blue and red lines run in as you scroll and meet when the deal does. */
export function How() {
  const ref = useRef<HTMLDivElement>(null), reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.95", "start 0.35"] });
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 28 }), dot = useTransform(p, [0.9, 1], [0, 1]);
  return (
    <div ref={ref} className="mt-12 rounded-[20px] border border-line bg-paper">
      <div className="relative flex h-1.5 overflow-visible rounded-t-[20px]" aria-hidden>
        <motion.span className="flex-1 origin-left rounded-tl-[20px] bg-bid" style={{ scaleX: reduce ? 1 : p }} /><motion.span className="flex-1 origin-right rounded-tr-[20px] bg-ask" style={{ scaleX: reduce ? 1 : p }} />
        <motion.span className="absolute left-1/2 top-1/2 -ml-2.5 -mt-2.5 size-5 rounded-full bg-ink" style={{ scale: reduce ? 1 : dot }} />
      </div>
      <ol className="grid sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex flex-col border-line p-6 max-lg:border-b max-lg:last:border-b-0 sm:p-7 sm:odd:border-r lg:border-r lg:last:border-r-0">
            <div className="flex h-[136px] flex-col justify-center">{s.art}</div>
            <h3 className="wide mt-6 text-[19px] font-bold leading-tight"><span className="num mr-2 text-ink-2">{i + 1}</span>{s.title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{s.body}</p>
          </li>))}
      </ol>
    </div>
  );
}
