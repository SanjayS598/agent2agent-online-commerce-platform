"use client";
import { transactionKey } from "@/lib/idempotency";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Star } from "lucide-react";
import { toast } from "sonner";
import { uploadMedia } from "@/lib/client/upload";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/client/api";
import { returnFault } from "@/lib/domain/fees";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";

function useTx(id: string) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(body: Record<string, unknown>, msg: string) {
    setBusy(String(body.action));
    try { await api(`/api/transactions/${id}`, { body, idempotencyKey: transactionKey(id, body) }); toast.success(msg); router.refresh(); return true; }
    catch { return false; } finally { setBusy(null); }
  }
  return { busy, act };
}

export function HandoverEntry({ id }: { id: string }) {
  const { busy, act } = useTx(id);
  const [code, setCode] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); act({ action: "confirm_handover", code }, "Handover confirmed. Payment is released after the inspection window."); }} className="flex gap-2">
      <Input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="Buyer's 6-digit code" className="num max-w-[240px] text-center text-[20px] font-bold tracking-[0.3em]" aria-label="Buyer's code" />
      <Button type="submit" loading={busy === "confirm_handover"} disabled={code.length !== 6}>Confirm handover</Button>
    </form>
  );
}

/** Either side can suggest a new time; nothing moves until the other agrees. */
export function PickupTime({ id, role, proposal, current }: { id: string; role: "buyer" | "seller"; proposal: { by: string; at: string; place: string | null; note: string | null } | null; current: string | null }) {
  const { busy, act } = useTx(id);
  const [open, setOpen] = useState(false), [at, setAt] = useState(""), [place, setPlace] = useState("");
  const when = (d: string) => new Date(d).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="space-y-3">
      {proposal && (proposal.by === role ? <p className="rounded-[16px] bg-bid-soft px-4 py-3 text-[14.5px]">You suggested <b suppressHydrationWarning>{when(proposal.at)}</b>{proposal.place ? ` at ${proposal.place}` : ""}. Waiting for their answer.</p> : (
        <div className="rounded-[14px] bg-warn-soft p-5"><p className="text-[16px] font-bold" suppressHydrationWarning>They&apos;d like to meet {when(proposal.at)}{proposal.place ? ` at ${proposal.place}` : ""}.</p><div className="mt-4 flex gap-2"><Button size="sm" loading={busy === "answer_pickup"} onClick={() => act({ action: "answer_pickup", accept: true }, "Pickup time confirmed")}>That works</Button><Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act({ action: "answer_pickup", accept: false }, "Kept the original time")}>Can&apos;t make it</Button></div></div>))}
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{current ? "Suggest another time" : "Suggest a time"}</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Suggest a pickup time" description="Meet somewhere public. The current plan stands until they agree.">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "propose_pickup", at: new Date(at).toISOString(), place: place.trim() || undefined }, "Suggestion sent")) setOpen(false); }}>
          <Field label="When"><Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required /></Field>
          <Field label="Where" hint="Leave blank to keep the same place"><Input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={160} /></Field>
          <Button type="submit" className="w-full" loading={busy === "propose_pickup"} disabled={!at}>Send suggestion</Button>
        </form>
      </Dialog>
    </div>
  );
}

/** The carrier's price rose after the buyer paid. Nothing is bought until the seller agrees to the difference. */
export function CoverShipping({ id, cents, netAfter }: { id: string; cents: number; netAfter: number }) {
  const { busy, act } = useTx(id);
  return (
    <div className="rounded-[14px] bg-warn-soft p-5">
      <p className="text-[16px] font-bold">Shipping went up {usd(cents)} after the deal.</p>
      <p className="mt-1 max-w-[56ch] text-[14px] text-ink-2">{netAfter > 0 ? `Take it from your payout and you get ${usd(netAfter)}. Otherwise the buyer is refunded.` : "That's more than you'd make, so the buyer will be refunded."}</p>
      {netAfter > 0 && <Button size="sm" className="mt-4" loading={busy === "cover_shipping"} onClick={() => act({ action: "cover_shipping" }, "Your agent is getting the label")}>Take it from my payout</Button>}
    </div>
  );
}
export function BookCollection({ id }: { id: string }) {
  const { busy, act } = useTx(id);
  return <Button size="sm" variant="secondary" loading={busy === "book_collection"} onClick={() => act({ action: "book_collection" }, "Collection booked")}>Collect it from me</Button>;
}

export function BuyerActions({ id, status, canReturn, canCancel, mindChangedCents }: { id: string; status: string; canReturn: boolean; canCancel: boolean; mindChangedCents: number | null }) {
  const { busy, act } = useTx(id);
  const [ret, setRet] = useState(false); const [dis, setDis] = useState(false);
  const [reason, setReason] = useState("not_as_described"); const [details, setDetails] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      {status === "DELIVERED" && <Button loading={busy === "confirm_receipt"} onClick={() => act({ action: "confirm_receipt" }, "Thanks. The seller gets paid now.")}>It arrived as described</Button>}
      {canReturn && <Button variant="secondary" onClick={() => setRet(true)}>Request a return</Button>}
      {["SHIPPED", "DELIVERED", "COMPLETED", "AWAITING_FULFILLMENT"].includes(status) && <Button variant="ghost" onClick={() => setDis(true)}>Report a problem</Button>}
      {canCancel && <Button variant="ghost" className="text-bad" loading={busy === "cancel"} onClick={() => { if (confirm("Cancel this purchase? You haven't been charged.")) act({ action: "cancel", reason: "Canceled by buyer" }, "Canceled. Nothing was charged."); }}>Cancel purchase</Button>}
      <Dialog open={ret} onOpenChange={setRet} title="Request a return" description="The seller has two days to respond. If it isn't as described, you're covered either way.">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "request_return", reason: reason.replace(/_/g, " "), details }, "Return requested")) setRet(false); }}>
          <Field label="Why"><Select value={reason} onChange={(e) => setReason(e.target.value)}><option value="not_as_described">Not as described</option><option value="damaged">Arrived damaged</option><option value="missing_parts">Missing parts</option><option value="changed_mind">Changed my mind</option></Select></Field>
          {reason === "changed_mind" && mindChangedCents !== null && <p className="rounded-[12px] bg-surface px-4 py-3 text-[14px]">{mindChangedCents > 0 ? <>You pay shipping both ways when you change your mind. You&apos;d get about <b className="num">{usd(mindChangedCents)}</b> back.</> : "Shipping it both ways costs more than you paid, so there would be nothing to refund."}</p>}
          <Field label="Details"><Textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} /></Field>
          <Button type="submit" className="w-full" loading={busy === "request_return"}>Send request</Button>
        </form>
      </Dialog>
      <Dispute id={id} open={dis} onOpenChange={setDis} />
    </div>
  );
}

export function SellerActions({ id, status, returns, returnCents }: { id: string; status: string; returnCents: number | null; returns: { id: string; status: string; reason: string }[] }) {
  const { busy, act } = useTx(id);
  const [dis, setDis] = useState(false);
  return (
    <div className="space-y-3">
      {returns.filter((r) => ["requested", "approved", "label_issued", "in_transit", "received"].includes(r.status)).map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-[12px] bg-warn-soft px-4 py-3 text-[14px]">
          <span className="flex-1">Return requested: {r.reason}{r.status === "requested" && returnCents !== null && <span className="mt-0.5 block text-[13px] text-ink-2">{returnFault(r.reason) === "seller" ? `Approving charges your card about ${usd(returnCents)} for shipping both ways.` : "The buyer changed their mind, so they pay for shipping both ways."}</span>}</span>
          {r.status === "requested" && <Button size="sm" loading={busy === "approve_return"} onClick={() => act({ action: "approve_return", returnId: r.id }, "Return approved. The buyer has the label.")}>Approve return</Button>}
          {["approved", "label_issued", "in_transit", "received"].includes(r.status) && <Button size="sm" loading={busy === "refund_return"} onClick={() => act({ action: "refund_return", returnId: r.id }, "Refunded")}>Refund buyer</Button>}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {["AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "COMPLETED"].includes(status) && <Button variant="ghost" onClick={() => setDis(true)}>Report a problem</Button>}
      </div>
      <Dispute id={id} open={dis} onOpenChange={setDis} />
    </div>
  );
}

function Dispute({ id, open, onOpenChange }: { id: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { busy, act } = useTx(id);
  const [reason, setReason] = useState("Item not received"); const [details, setDetails] = useState(""); const [evidence, setEvidence] = useState("");
  const [photos, setPhotos] = useState<string[]>([]); const [uploading, setUploading] = useState(false);
  async function pick(files: FileList | null) { if (!files?.length) return; setUploading(true); try { const paths = await Promise.all(Array.from(files).slice(0, 8 - photos.length).map(uploadMedia)); setPhotos((p) => [...p, ...paths]); } catch (e) { toast.error((e as Error).message); } finally { setUploading(false); } }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Report a problem" description="A person on our team reviews every dispute. Payouts are held until it's resolved.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "dispute", reason, details, evidence: [...(evidence.trim() ? [{ kind: "text", text: evidence.trim() }] : []), ...photos.map((p) => ({ kind: "photo", url: `/api/media/${p}` }))] }, "Dispute opened. We'll be in touch within a day.")) onOpenChange(false); }}>
        <Field label="What happened"><Select value={reason} onChange={(e) => setReason(e.target.value)}>{["Item not received", "Not as described", "Damaged in transit", "Counterfeit", "Buyer didn't show up", "Other"].map((r) => <option key={r}>{r}</option>)}</Select></Field>
        <Field label="Describe it" hint="At least a sentence"><Textarea value={details} onChange={(e) => setDetails(e.target.value)} minLength={10} maxLength={4000} required /></Field>
        <Field label="Evidence" hint="Optional. Tracking notes, what you observed."><Textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={1000} className="min-h-16" /></Field>
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => <span key={p} className="relative size-16 overflow-hidden rounded-[12px]">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/media/${p}`} alt="Evidence" className="size-full object-cover" /></span>)}
          {photos.length < 8 && <label className="grid size-16 cursor-pointer place-items-center rounded-[12px] border-2 border-dashed border-line-2 hover:border-ink focus-within:border-ink">{uploading ? <span className="live-dot" /> : <Camera className="size-5" strokeWidth={2.6} />}<input type="file" accept="image/*" multiple className="sr-only" aria-label="Add photos" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} /></label>}
        </div>
        <Button type="submit" className="w-full" disabled={uploading} loading={busy === "dispute"}>Open dispute</Button>
      </form>
    </Dialog>
  );
}

export function ReviewForm({ id, role }: { id: string; role: "buyer" | "seller" }) {
  const { busy, act } = useTx(id);
  const [rating, setRating] = useState(0); const [accuracy, setAccuracy] = useState(0); const [comment, setComment] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); act({ action: "review", rating, accuracy: role === "buyer" ? accuracy || null : null, comment: comment || null }, "Thanks for the review"); }}>
      <Stars label={role === "buyer" ? "How was the seller?" : "How was the buyer?"} value={rating} onChange={setRating} />
      {role === "buyer" && <Stars label="Was it as described?" value={accuracy} onChange={setAccuracy} />}
      <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} className="min-h-16" placeholder="Optional comment" aria-label="Comment" />
      <Button type="submit" size="sm" disabled={!rating} loading={busy === "review"}>Post review</Button>
    </form>
  );
}
function Stars({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div><p className="mb-1.5 text-[15px] font-bold">{label}</p>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => onChange(n)} className="p-0.5"><Star className={cn("size-9 transition-[color,scale] duration-300 ease-[var(--ease-snap)]", n <= value ? "scale-110 fill-ink text-ink" : "text-line-2")} /></button>
      ))}</div>
    </div>
  );
}
