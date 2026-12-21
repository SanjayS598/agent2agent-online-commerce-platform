"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { AgentMark } from "@/components/ui";
import { ChatPanel } from "@/components/chat/chat-panel";

/** Persistent agent access from every screen: floating button, ⌘K / Ctrl-K, slide-over conversation. */
export function AgentDock({ agentName, agentHandle }: { agentName: string; agentHandle: string }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setOpen(false), [path]);
  const onHome = path === "/home";
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      {!onHome && (
        <DialogPrimitive.Trigger asChild>
          <motion.button initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3, type: "spring", bounce: 0.25 }}
            className="fixed bottom-20 right-4 z-30 flex items-center gap-2.5 rounded-full bg-ink py-2 pl-2 pr-4 text-[14px] font-medium text-white shadow-[0_12px_32px_-8px_rgba(0,0,0,.45)] transition-transform hover:-translate-y-0.5 lg:bottom-6 lg:right-6">
            <AgentMark handle={agentHandle} size={28} />
            Ask {agentName.split("'")[0]}&apos;s agent
            <kbd className="ml-1 hidden rounded-[5px] bg-white/15 px-1.5 py-0.5 text-[11px] font-medium text-white/80 sm:inline">⌘K</kbd>
          </motion.button>
        </DialogPrimitive.Trigger>
      )}
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount><motion.div className="fixed inset-0 z-40 bg-black/15" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} /></DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount>
              <motion.div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col border-l border-line bg-paper px-4 pb-4 shadow-[-24px_0_80px_-30px_rgba(0,0,0,.3)] focus:outline-none"
                initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", bounce: 0, duration: 0.42 }}>
                <div className="flex items-center gap-3 border-b border-line py-4">
                  <AgentMark handle={agentHandle} size={32} />
                  <div className="flex-1"><DialogPrimitive.Title className="text-[15px] font-semibold">{agentName}</DialogPrimitive.Title><DialogPrimitive.Description className="text-[12.5px] text-muted">Tell it what to buy, sell, trade or upgrade.</DialogPrimitive.Description></div>
                  <DialogPrimitive.Close className="rounded-full p-2 text-muted hover:bg-surface hover:text-ink" aria-label="Close"><X className="size-4" /></DialogPrimitive.Close>
                </div>
                <div className="min-h-0 flex-1 pt-3"><ChatPanel agentName={agentName} agentHandle={agentHandle} compact autoFocus /></div>
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
