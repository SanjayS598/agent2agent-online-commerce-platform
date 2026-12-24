"use client";
import { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/client/api";
import { AgentMark } from "@/components/ui";

export type Msg = { id: string; side: "buyer" | "seller" | "system"; type: string; body: string; terms: Record<string, unknown> | null; round: number; created_at: string };
const LABEL: Record<string, string> = { initial_offer: "Offer", counter_offer: "Counter", acceptance: "Accepted", rejection: "Declined", withdrawal: "Withdrew", product_inquiry: "Question", clarification_request: "Question", clarification_response: "Answer", conditional_acceptance: "Conditional yes", final_offer: "Final offer" };

function price(m: Msg) {
  const t = m.terms ?? {};
  if (typeof t.price_cents === "number") return t.price_cents;
  if (typeof t.price === "number") return Math.round(t.price * 100);
  return null;
}

export function Transcript({ messages, me, handles, live }: { messages: Msg[]; me: "buyer" | "seller"; handles: { buyer: string; seller: string }; live: boolean }) {
  const reduce = useReducedMotion();
  const end = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => { end.current?.scrollIntoView({ behavior: first.current ? "auto" : "smooth", block: "nearest" }); first.current = false; }, [messages.length]);
  return (
    <div className="space-y-3">
      <AnimatePresence initial={false}>
        {messages.map((m) => {
          if (m.side === "system") return (
            <motion.p key={m.id} layout initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} className="py-2 text-center text-[12.5px] text-muted">{m.body}</motion.p>
          );
          const mine = m.side === me;
          const p = price(m);
          const accent = m.side === "buyer" ? "text-bid" : "text-ask";
          return (
            <motion.div key={m.id} layout initial={reduce ? false : { opacity: 0, x: mine ? 90 : -90, scaleX: 0.7 }} animate={{ opacity: 1, x: 0, scaleX: 1 }} transition={{ type: "spring", bounce: 0.35, duration: 0.6 }}
              className={cn("flex items-end gap-2.5", mine && "flex-row-reverse")}>
              <AgentMark handle={handles[m.side]} size={32} />
              <div className={cn("max-w-[78%] rounded-[22px] px-5 py-3.5", mine ? "rounded-br-[5px] bg-ink text-white" : "rounded-bl-[5px] bg-surface")}>
                <div className={cn("mb-1 flex items-center gap-2 text-[12.5px] font-semibold", mine ? "text-white/75" : "text-ink-2")}>
                  <span>{mine ? "Your agent" : m.side === "buyer" ? "Buyer's agent" : "Seller's agent"}</span>
                  {LABEL[m.type] && <span>{LABEL[m.type]}</span>}
                  {m.round > 0 && <span className="num">round {m.round}</span>}
                </div>
                <p className="text-[15px] font-medium leading-relaxed">{m.body}</p>
                {p != null && <p className={cn("display num mt-2 text-[32px]", mine ? (m.side === "buyer" ? "text-[#8FA0FF]" : "text-[#FF8FB4]") : accent)}>{usd(p)}</p>}
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
      {live && (
        <div className="flex items-center gap-2 pt-1 text-[14px] font-semibold text-ink-2">
          <span className="live-dot scale-125" />
          Agents are negotiating
        </div>
      )}
      <div ref={end} />
    </div>
  );
}
