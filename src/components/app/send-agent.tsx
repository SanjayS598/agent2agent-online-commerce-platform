"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { Button, Dialog, Field, MoneyInput, Textarea } from "@/components/ui";

export function SendAgent({ listingId, title, priceCents, estimateCents, shippingCents, near }: { near?: { label: string; miles?: number }; listingId: string; title: string; priceCents: number; estimateCents: number | null; shippingCents: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [max, setMax] = useState<number | null>(Math.round((priceCents * 1.08 + shippingCents) / 500) * 500);
  const [target, setTarget] = useState<number | null>(estimateCents && estimateCents < priceCents ? Math.round(estimateCents * 0.95 / 500) * 500 : Math.round(priceCents * 0.88 / 500) * 500);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!max) return;
    setBusy(true);
    try {
      const r = await api<{ negotiationId: string }>("/api/negotiations", { body: { listingId, maxTotalCents: max, targetCents: target, instruction: note || undefined, ...(near ? { near: near.label, radiusMiles: near.miles } : {}) } });
      toast.success("Your agent is on it");
      router.push(`/negotiations/${r.negotiationId}`);
    } catch { setBusy(false); }
  }
  return (
    <>
      <Button size="lg" variant="bid" className="w-full" onClick={() => setOpen(true)}><Bot className="size-5" strokeWidth={2.6} />Send my agent</Button>
      <Dialog open={open} onOpenChange={setOpen} title={`Negotiate for ${title}`} description="Your agent opens below your target, concedes slowly, and never goes above your limit. Neither number is shown to the seller.">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hoping for" hint="Price only"><MoneyInput cents={target} onCents={setTarget} /></Field>
            <Field label="Absolute limit" hint="All-in: price, shipping and tax"><MoneyInput cents={max} onCents={setMax} /></Field>
          </div>
          <p className="num rounded-[14px] bg-surface px-4 py-3 text-[14px] font-semibold text-ink-2">Asking {usd(priceCents)}{estimateCents ? `. Similar items sold for about ${usd(estimateCents)}.` : "."}</p>
          {near && <p className="text-[14px] text-ink-2">You searched around <b className="text-ink">{near.label}</b>, so your agent can agree to pick it up there.</p>}
          <Field label="Anything your agent should know" hint="Optional. For example: only if it includes the original box."><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} className="min-h-20" /></Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="bid" onClick={go} loading={busy} disabled={!max || (target != null && target > max)}>Start negotiating</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
