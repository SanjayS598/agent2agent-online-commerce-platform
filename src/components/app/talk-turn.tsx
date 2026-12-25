"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";
import { api, usd } from "@/lib/client/api";
import { Button, Field, MoneyInput, Textarea } from "@/components/ui";

export interface TurnView { id: string; side: "buyer" | "seller"; site: string; url: string | null; status: string; automatic: boolean; binding: boolean; draft: { action: "offer" | "accept" | "end" | "answer"; priceCents: number | null; text: string; tactic?: string } | null; askCents: number; shippingCents: number | null; limitCents: number; theirLastCents: number | null; agreedCents: number | null; myLastCents: number | null; error: string | null }

const WILL = { offer: "offer", accept: "agree to", end: "", answer: "" };
/** Whatever this conversation needs next, and only that. */
export function TalkTurn({ t }: { t: TurnView }) {
  const router = useRouter(), them = t.side === "buyer" ? "seller" : "buyer";
  const [text, setText] = useState(t.draft?.text ?? ""), [reply, setReply] = useState(""), [price, setPrice] = useState<number | null>(null), [exact, setExact] = useState(false), [busy, setBusy] = useState<string | null>(null), [copied, setCopied] = useState(false);
  async function act(body: Record<string, unknown>, msg?: string) {
    setBusy(String(body.action));
    try { await api(`/api/outside/${t.id}`, { body }); if (msg) toast.success(msg); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(null); }
  }
  async function copy() {
    // The copy starts first: opening a tab takes the focus that browsers ask for.
    const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"));
    if (t.url) window.open(t.url, "_blank", "noopener,noreferrer");
    setCopied(true);
    try { await done; toast.success("Copied. Paste it there."); } catch { toast.error("Your browser blocked copying. Select the text instead."); }
  }
  const [more, setMore] = useState<number | null>(null);
  /** What a price means for them, in the terms they decide in. */
  const sums = (cents: number) => {
    const total = cents + (t.shippingCents ?? 0), off = t.askCents - cents;
    return <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] bg-line sm:grid-cols-3">{([[t.side === "buyer" ? "You'd pay" : "They'd pay", usd(t.side === "buyer" ? total : cents), t.side === "buyer" && t.shippingCents ? `with ${usd(t.shippingCents)} shipping` : ""], ["Asking price", usd(t.askCents), off > 0 ? `${usd(off)} less` : "no discount"], [t.side === "buyer" ? "Your limit" : "Your minimum", usd(t.side === "buyer" ? t.limitCents + (t.shippingCents ?? 0) : t.limitCents), ""]] as const).map(([k, v, note]) => <div key={k} className="bg-surface px-4 py-3 last:col-span-2 sm:last:col-span-1"><dt className="text-[13px] text-ink-2">{k}</dt><dd className="num wide text-[20px] font-bold leading-tight">{v}</dd>{note && <dd className="num text-[13px] text-ink-2">{note}</dd>}</div>)}</dl>;
  };
  const stop = <Button variant="ghost" size="sm" loading={busy === "stop"} onClick={() => act({ action: "stop" }, "Stopped")}>Stop this one</Button>;
  const card = "rounded-[20px] border-2 border-ink bg-paper p-5 sm:p-7", h = "wide text-[21px] font-bold leading-tight";

  if (t.status === "sending") return <div className={card}><p className={h}>Sending to {t.site}</p></div>;
  if (t.status === "agreed") return (
    <div className={card}>
      <p className={h}>{usd(t.agreedCents)} agreed</p>
      <p className="mt-2 text-[15px] text-ink-2">{t.side === "buyer" ? `Pay for it on ${t.site}, using their checkout. Your payment and protection come from ${t.site}, not Amidly.` : `Finish the sale on ${t.site}. Once it's done, your agent takes the item off Amidly.`}</p>
      {t.agreedCents && sums(t.agreedCents)}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {t.url && <a href={t.url} target="_blank" rel="noopener noreferrer nofollow" className="meet inline-flex h-11 items-center gap-2 rounded-[var(--radius-control)] bg-ink px-5 text-[14.5px] font-semibold text-white">Open {t.site}<ExternalLink className="size-4" strokeWidth={2.4} /></a>}
        <Button variant="secondary" loading={busy === "finished"} onClick={() => act({ action: "finished" }, "Done")}>{t.side === "buyer" ? "I bought it" : "It's sold"}</Button>
        <Button variant="ghost" size="sm" loading={busy === "stop"} onClick={() => act({ action: "stop" }, "Closed")}>It fell through</Button>
      </div>
    </div>);
  if (t.status === "your_turn" && t.draft) {
    const d = t.draft, over = d.action === "accept" && !t.automatic, bound = over && t.binding && t.side === "buyer" && d.tactic === "they_agreed", lost = d.action === "end" && !t.automatic, title = over ? `They'll ${t.side === "buyer" ? "take" : "pay"} ${usd(d.priceCents)}` : lost ? (d.tactic === "gone" ? "It's gone" : "No deal at your price") : d.action === "end" ? "Your agent would walk away" : d.action === "answer" ? `The ${them} asked something` : `Your agent wants to ${WILL[d.action]} ${usd(d.priceCents)}`;
    return (
      <div className={card}>
        <p className={h}>{title}</p>
        {t.error && <p className="mt-2 text-[14.5px] font-semibold text-bad">{t.error}</p>}
        {t.automatic ? <>
          <p className="mt-2 text-[15px] text-ink-2">{d.action === "end" ? "The offer is under your minimum and they've stopped moving." : "It fits your minimum. On eBay the answer is a commitment to sell, so it waits for you."}</p>
          {d.text && <p className="mt-4 rounded-[14px] bg-surface px-4 py-3 text-[15.5px] font-medium">{d.text}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-2"><Button loading={busy === "send_ebay"} onClick={() => act({ action: "send_ebay" }, "Sent to eBay")}>{d.action === "accept" ? `Accept ${usd(d.priceCents)}` : d.action === "end" ? "Decline the offer" : `Counter with ${usd(d.priceCents)}`}</Button>{stop}</div>
        </> : <>
          <p className="mt-2 text-[15px] text-ink-2">{d.action === "answer" && !d.text ? "Your listing doesn't say, and your agent won't guess. Write the answer and your agent carries on from there." : over && bound ? `They accepted your offer. On ${t.site} that's a promise to buy, so finish it there.` : over ? `That's where the negotiation ended, and it's ${t.side === "buyer" ? "inside your limit" : "above your minimum"}. Nothing is agreed until you send this. Do you want it?` : lost ? (d.tactic === "gone" ? "The item isn't available any more. Send this if you'd like to be polite." : `${t.theirLastCents ? `The best they'd do is ${usd(t.theirLastCents)}, and your ${t.side === "buyer" ? "limit" : "minimum"} is ${usd(t.limitCents)}.` : "They've stopped moving."} Your agent would leave it here.`) : `Send this on ${t.site}, then come back with what they say.`}</p>
          {over && sums(d.priceCents!)}
          <Field label="Message" className="mt-4"><Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} className="min-h-20 text-[16px]" /></Field>
          {t.binding && t.side === "buyer" && d.action !== "end" && d.action !== "answer" && <p className="mt-2 text-[13.5px] font-medium text-ink-2">On {t.site}, an offer is a promise to buy if the seller says yes. Use their offer button and enter {usd(d.priceCents)}.</p>}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Button variant={copied ? "secondary" : "primary"} className="h-auto min-h-11 whitespace-normal py-2 text-left" onClick={copy} disabled={!text.trim()}><Copy className="size-4 shrink-0" strokeWidth={2.4} />{over ? "Take it: copy" : "Copy"}{t.url ? ` and open ${t.site}` : " message"}</Button>
            <Button variant={copied ? "primary" : "secondary"} loading={busy === "sent"} disabled={!text.trim()} onClick={() => act({ action: "sent", text })}>I sent it</Button>{bound ? null : over || lost ? <Button variant="ghost" size="sm" loading={busy === "stop"} onClick={() => act({ action: "stop" }, "Closed")}>{over ? "No, leave it" : "Close without replying"}</Button> : stop}
          </div>
          {lost && t.side === "buyer" && d.tactic !== "gone" && <form className="mt-6 flex flex-wrap items-end gap-3 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); void act({ action: "raise", maxTotalCents: more }, "Your agent is back on it"); }}>
            <Field label="Or pay a bit more" hint={`Now ${usd(t.limitCents + (t.shippingCents ?? 0))}${t.shippingCents ? " with shipping" : ""}`} className="max-w-[200px]"><MoneyInput cents={more} onCents={setMore} /></Field><Button type="submit" variant="secondary" className="mb-6" loading={busy === "raise"} disabled={!more}>Raise my limit</Button></form>}
        </>}
      </div>);
  }
  if (t.status === "waiting") return t.automatic ? <div className={card}><p className={h}>Waiting for the buyer on eBay</p><p className="mt-2 text-[15px] text-ink-2">Your agent checks every few minutes and answers when they do.</p><div className="mt-4">{stop}</div></div> : (
    <form className={card} onSubmit={(e) => { e.preventDefault(); void act({ action: "heard", text: reply || `They said ${usd(price)}`, ...(exact && price ? { priceCents: price } : {}) }); }}>
      <p className={h}>What did the {them} say?</p>
      <p className="mt-2 text-[15px] text-ink-2">Paste their answer from {t.site}. Your agent works out the next move.</p>
      <Field label="Their message" className="mt-4"><Textarea value={reply} onChange={(e) => setReply(e.target.value)} maxLength={2000} className="min-h-20 text-[16px]" placeholder={`Could you do ${usd(Math.round((t.myLastCents ?? 20000) * (t.side === "buyer" ? 1.1 : 0.9) / 500) * 500)}?`} /></Field>
      {exact && <Field label="Their price" className="mt-3 max-w-[220px]"><MoneyInput cents={price} onCents={setPrice} /></Field>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button type="submit" loading={busy === "heard"} disabled={!reply.trim() && !(exact && price)}>Tell my agent</Button>
        {t.myLastCents && <><Button type="button" variant="secondary" onClick={() => act({ action: "heard", text: "Yes" })}>They said yes</Button><Button type="button" variant="secondary" onClick={() => act({ action: "heard", text: "No" })}>They said no</Button></>}
        {!exact && <Button type="button" variant="ghost" size="sm" onClick={() => setExact(true)}>Enter a price instead</Button>}{stop}
      </div>
    </form>);
  return null;
}
