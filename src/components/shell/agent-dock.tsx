"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { AgentMark } from "@/components/ui";
import { ChatPanel } from "@/components/chat/chat-panel";

/** Open the assistant from anywhere, optionally with something already said. */
export const askAgent = (text?: string) => window.dispatchEvent(new CustomEvent("agent:open", { detail: text }));

/** Persistent agent access from every screen: floating button, ⌘K / Ctrl-K, slide-over conversation. */
export function AgentDock({ agentName, agentHandle }: { agentName: string; agentHandle: string }) {
  const [open, setOpen] = useState(false);
  const [say, setSay] = useState<string | undefined>();
  const path = usePathname();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSay(undefined); setOpen((o) => !o); } };
    const onAsk = (e: Event) => { setSay((e as CustomEvent<string | undefined>).detail || undefined); setOpen(true); };
    window.addEventListener("keydown", onKey); window.addEventListener("agent:open", onAsk);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("agent:open", onAsk); };
  }, []);
  useEffect(() => setOpen(false), [path]);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSay(undefined); }}>
      <DialogPrimitive.Trigger asChild>
        <motion.button data-tour="chat" aria-label="Ask your agent" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} whileHover="hover" whileTap={{ scale: 0.9 }} transition={{ type: "spring", stiffness: 260, damping: 17, delay: 0.25 }}
          className="fixed bottom-[92px] right-4 z-30 flex items-center rounded-full bg-ink p-2 text-[15px] font-bold text-white shadow-[-6px_8px_24px_-6px_rgba(43,68,255,.55),6px_8px_24px_-6px_rgba(214,51,108,.5)] lg:bottom-6 lg:right-6">
          <motion.span variants={{ hover: { rotate: [0, -16, 12, 0] } }} transition={{ duration: 0.5 }}><AgentMark handle={agentHandle} size={40} /></motion.span>
          <span className="hidden items-center gap-2.5 pl-3 pr-3 lg:flex">Ask your agent<kbd className="rounded-[6px] bg-white/18 px-1.5 py-0.5 font-sans text-[11.5px] font-semibold">⌘K</kbd></span>
        </motion.button>
      </DialogPrimitive.Trigger>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount><motion.div className="fixed inset-0 z-40 bg-black/25" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} /></DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount>
              <motion.div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[480px] flex-col bg-paper px-4 pb-4 focus:outline-none sm:inset-y-3 sm:right-3 sm:rounded-[28px] sm:px-5"
                initial={{ x: "105%", skewX: -6 }} animate={{ x: 0, skewX: 0 }} exit={{ x: "105%", skewX: 4 }} transition={{ type: "spring", stiffness: 210, damping: 25 }}>
                <div className="flex items-center gap-3 border-b-2 border-line py-4">
                  <motion.span initial={{ rotate: -90, scale: 0.4 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: "spring", bounce: 0.5, delay: 0.15 }}><AgentMark handle={agentHandle} size={42} /></motion.span>
                  <div className="flex-1"><DialogPrimitive.Title className="wide text-[19px] font-bold leading-tight">{agentName}</DialogPrimitive.Title><DialogPrimitive.Description className="text-[13px] text-ink-2">Say what you need. Every screen works without it too.</DialogPrimitive.Description></div>
                  <DialogPrimitive.Close className="rounded-full p-2 text-ink-2 transition-transform duration-300 hover:rotate-90 hover:bg-surface hover:text-ink" aria-label="Close"><X className="size-5" /></DialogPrimitive.Close>
                </div>
                <div className="min-h-0 flex-1 pt-3"><ChatPanel agentName={agentName} agentHandle={agentHandle} compact autoFocus initial={say} /></div>
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
