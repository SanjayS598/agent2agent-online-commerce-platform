"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";

function useTx(id: string) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(body: Record<string, unknown>, msg: string) {
    setBusy(String(body.action));
    try { await api(`/api/transactions/${id}`, { body, idempotencyKey: `${id}:${body.action}:${JSON.stringify(body).length}:${Date.now() >> 12}` }); toast.success(msg); router.refresh(); return true; }
    catch { return false; } finally { setBusy(null); }
  }
  return { busy, act };
}

export function HandoverEntry({ id }: { id: string }) {
  const { busy, act } = useTx(id);
  const [code, setCode] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); act({ action: "confirm_handover", code }, "Handover confirmed. Payment is released after the inspection window."); }} className="flex gap-2">
      <Input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="Buyer's 6-digit code" className="num max-w-[200px] text-center text-[18px] tracking-[0.3em]" aria-label="Buyer's code" />
      <Button type="submit" loading={busy === "confirm_handover"} disabled={code.length !== 6}>Confirm handover</Button>
    </form>
  );
}

export function BuyerActions({ id, status, canReturn, canCancel }: { id: string; status: string; canReturn: boolean; canCancel: boolean }) {
  const { busy, act } = useTx(id);
  const [ret, setRet] = useState(false); const [dis, setDis] = useState(false);
  const [reason, setReason] = useState("not_as_described"); const [details, setDetails] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      {status === "DELIVERED" && <Button loading={busy === "confirm_receipt"} onClick={() => act({ action: "confirm_receipt" }, "Thanks. The seller gets paid now.")}>It arrived as described</Button>}
      {canReturn && <Button variant="secondary" onClick={() => setRet(true)}>Request a return</Button>}
      {["SHIPPED", "DELIVERED", "COMPLETED", "AWAITING_FULFILLMENT"].includes(status) && <Button variant="ghost" onClick={() => setDis(true)}>Report a problem</Button>}
      {canCancel && <Button variant="ghost" className="text-bad" loading={busy === "cancel"} onClick={() => { if (confirm("Cancel this purchase? Any payment is refunded in full.")) act({ action: "cancel", reason: "Canceled by buyer" }, "Canceled and refunded"); }}>Cancel purchase</Button>}
      <Dialog open={ret} onOpenChange={setRet} title="Request a return" description="The seller has two days to respond. If it isn't as described, you're covered either way.">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "request_return", reason: reason.replace(/_/g, " "), details }, "Return requested")) setRet(false); }}>
          <Field label="Why"><Select value={reason} onChange={(e) => setReason(e.target.value)}><option value="not_as_described">Not as described</option><option value="damaged">Arrived damaged</option><option value="missing_parts">Missing parts</option><option value="changed_mind">Changed my mind</option></Select></Field>
          <Field label="Details"><Textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} /></Field>
          <Button type="submit" className="w-full" loading={busy === "request_return"}>Send request</Button>
        </form>
      </Dialog>
      <Dispute id={id} open={dis} onOpenChange={setDis} />
    </div>
  );
}

export function SellerActions({ id, status, returns }: { id: string; status: string; returns: { id: string; status: string; reason: string }[] }) {
  const { busy, act } = useTx(id);
  const [dis, setDis] = useState(false);
  return (
    <div className="space-y-3">
      {returns.filter((r) => ["requested", "approved", "label_issued", "in_transit", "received"].includes(r.status)).map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-[12px] bg-warn-soft px-4 py-3 text-[14px]">
          <span className="flex-1">Return requested: {r.reason}</span>
          {r.status === "requested" && <Button size="sm" loading={busy === "approve_return"} onClick={() => act({ action: "approve_return", returnId: r.id }, "Return approved. A prepaid label was sent to the buyer.")}>Approve return</Button>}
          {["approved", "label_issued", "in_transit", "received"].includes(r.status) && <Button size="sm" loading={busy === "refund_return"} onClick={() => act({ action: "refund_return", returnId: r.id }, "Refunded")}>Refund buyer</Button>}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {["PAID", "AWAITING_FULFILLMENT"].includes(status) && <Button variant="ghost" className="text-bad" loading={busy === "cancel"} onClick={() => { if (confirm("Cancel this sale? The buyer is refunded and it may affect your rating.")) act({ action: "cancel", reason: "Canceled by seller" }, "Sale canceled"); }}>Cancel sale</Button>}
        {["SHIPPED", "DELIVERED", "COMPLETED", "DISPUTED"].includes(status) && status !== "DISPUTED" && <Button variant="ghost" onClick={() => setDis(true)}>Report a problem</Button>}
      </div>
      <Dispute id={id} open={dis} onOpenChange={setDis} />
    </div>
  );
}

function Dispute({ id, open, onOpenChange }: { id: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { busy, act } = useTx(id);
  const [reason, setReason] = useState("Item not received"); const [details, setDetails] = useState(""); const [evidence, setEvidence] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Report a problem" description="A person on our team reviews every dispute. Payouts are held until it's resolved.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "dispute", reason, details, evidence: evidence.trim() ? [{ kind: "text", text: evidence.trim() }] : [] }, "Dispute opened. We'll be in touch within a day.")) onOpenChange(false); }}>
        <Field label="What happened"><Select value={reason} onChange={(e) => setReason(e.target.value)}>{["Item not received", "Not as described", "Damaged in transit", "Counterfeit", "Buyer didn't show up", "Other"].map((r) => <option key={r}>{r}</option>)}</Select></Field>
        <Field label="Describe it" hint="At least a sentence"><Textarea value={details} onChange={(e) => setDetails(e.target.value)} minLength={10} maxLength={4000} required /></Field>
        <Field label="Evidence" hint="Optional. Tracking notes, what you observed."><Textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={1000} className="min-h-16" /></Field>
        <Button type="submit" className="w-full" loading={busy === "dispute"}>Open dispute</Button>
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
    <div><p className="mb-1.5 text-[13.5px] font-medium">{label}</p>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => onChange(n)} className="p-0.5"><Star className={cn("size-6 transition-colors", n <= value ? "fill-ink text-ink" : "text-line-2")} /></button>
      ))}</div>
    </div>
  );
}
