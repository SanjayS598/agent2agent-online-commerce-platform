"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { Hand } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { Button, Field, Input, MoneyInput, Textarea } from "@/components/ui";

export function NegotiationControls({ id, side, paused, manual, myTurn, theirs }: { id: string; side: "buyer" | "seller"; paused: boolean; manual: boolean; myTurn: boolean; theirs: number | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState(""), [price, setPrice] = useState<number | null>(null), [say, setSay] = useState("");
  async function act(body: Record<string, unknown>, msg: string, key = String(body.action)) {
    setBusy(key);
    try { await api(`/api/negotiations/${id}`, { method: "PATCH", body }); toast.success(msg); setText(""); setSay(""); setPrice(null); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(null); }
  }
  if (manual) return (
    <motion.div initial={{ scaleX: 0.85, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} transition={{ type: "spring", bounce: 0.4, duration: 0.6 }} className="space-y-4 rounded-[var(--radius-panel)] bg-ink p-5 text-white">
      <div className="flex items-center gap-3"><motion.span animate={{ rotate: myTurn ? [0, 18, -10, 0] : 0 }} transition={{ duration: 0.9, repeat: myTurn ? Infinity : 0, repeatDelay: 2 }}><Hand className="size-7" strokeWidth={2.4} /></motion.span><div><p className="wide text-[20px] font-bold leading-tight">{myTurn ? "Your move" : "Waiting for them"}</p><p className="text-[13.5px] text-white/80">{theirs !== null ? `Their last number is ${usd(theirs)}.` : "They haven't named a price yet."}</p></div></div>
      {myTurn && <>
        {theirs !== null && <Button className="w-full bg-white text-ink hover:text-white" loading={busy === "accept"} onClick={() => act({ action: "move", move: "accept" }, "Accepted", "accept")}>Accept {usd(theirs)}</Button>}
        <form className="space-y-3 text-ink" onSubmit={(e) => { e.preventDefault(); if (price) void act({ action: "move", move: "offer", priceCents: price, message: say.trim() || undefined }, "Offer sent", "offer"); }}>
          <MoneyInput cents={price} onCents={setPrice} aria-label="Your offer" placeholder={side === "buyer" ? "Your offer" : "Your price"} />
          <Input value={say} onChange={(e) => setSay(e.target.value)} maxLength={400} placeholder="Add a message" aria-label="Message" />
          <div className="flex gap-2"><Button type="submit" variant="bid" className="flex-1" disabled={!price} loading={busy === "offer"}>Send offer</Button><Button type="button" variant="danger" loading={busy === "reject"} onClick={() => act({ action: "move", move: "reject" }, "You ended it", "reject")}>End it</Button></div>
        </form>
      </>}
      <p className="text-[13px] leading-relaxed text-white/80">Your saved limits still apply. Contact details and outside payments are blocked.</p>
      <button onClick={() => act({ action: "manual", on: false }, "Your agent is back on it")} className="text-[14.5px] font-bold"><span className="meet-line">Hand it back to my agent</span></button>
    </motion.div>
  );
  return (
    <div className="space-y-5">
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) void act({ action: "instruct", text: text.trim() }, "Your agent will use that from its next move"); }} className="space-y-2">
        <Field label="Tell your agent something"><Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={600} className="min-h-20" placeholder="Ask if the case is included" /></Field>
        <Button size="sm" type="submit" variant="secondary" loading={busy === "instruct"} disabled={!text.trim()}>Send to your agent</Button>
      </form>
      <div className="flex flex-wrap gap-2 border-t-2 border-line pt-5">
        <Button size="sm" loading={busy === "manual"} onClick={() => act({ action: "manual", on: true }, "It's yours. Your agent is standing by.")}><Hand className="size-4" strokeWidth={2.6} />Take over</Button>
        {paused ? <Button size="sm" variant="secondary" loading={busy === "resume"} onClick={() => act({ action: "resume" }, "Resumed")}>Resume</Button> : <Button size="sm" variant="secondary" loading={busy === "pause"} onClick={() => act({ action: "pause" }, "Paused")}>Pause</Button>}
        <Button size="sm" variant="ghost" className="text-bad" loading={busy === "withdraw"} onClick={() => { if (confirm("Walk away from this negotiation?")) void act({ action: "withdraw" }, "You walked away"); }}>Walk away</Button>
      </div>
    </div>
  );
}
