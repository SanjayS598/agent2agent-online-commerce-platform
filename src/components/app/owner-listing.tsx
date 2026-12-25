"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { type Fee, sellerNet } from "@/lib/domain/fees";
import { Button, Dialog, Field, Input, MoneyInput, Textarea } from "@/components/ui";
import { SellingTerms, termsBody, type Terms } from "./selling-terms";
import { RecommendPrice } from "./recommend-price";

export interface OwnerListing { id: string; title: string; description: string; defects: string[]; accessories: string[]; category: string; productKey: string | null; condition: string; specs: Record<string, string | number>; ships: boolean; shippingPayer: string; status: string; priceCents: number; minNetCents: number; feeRate: Fee; sellerShippingCents: number; terms: Terms; waiting: boolean; advice: { priceCents: number; reason: string } | null }

export function OwnerListingControls({ l }: { l: OwnerListing }) {
  const router = useRouter();
  const [price, setPrice] = useState<number | null>(l.priceCents);
  const [min, setMin] = useState<number | null>(l.minNetCents);
  const [terms, setTerms] = useState(l.terms);
  const [text, setText] = useState({ title: l.title, description: l.description, defects: l.defects.join("\n"), accessories: l.accessories.join("\n") });
  const [open, setOpen] = useState<null | "agent" | "words">(null);
  const [busy, setBusy] = useState<string | null>(null);
  async function act(body: Record<string, unknown>, msg: string, key = String(body.action)) {
    setBusy(key);
    try { await api(`/api/listings/${l.id}`, { method: "PATCH", body }); toast.success(msg); setOpen(null); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(null); }
  }
  const editable = ["active", "draft", "withdrawn"].includes(l.status);
  const net = price ? sellerNet(price, l.feeRate, l.sellerShippingCents) : 0;
  return (
    <div className="lock space-y-5 rounded-[var(--radius-panel)] bg-surface p-5 sm:p-6">
      {l.advice && editable && (
        <div className="snap flex flex-wrap items-center gap-3 rounded-[14px] bg-ink p-4 text-white">
          <p className="min-w-[180px] flex-1 text-[14px] font-medium"><b className="num wide block text-[22px] font-bold">Consider {usd(l.advice.priceCents)}</b>{l.advice.reason}</p>
          <Button size="sm" className="bg-white text-ink hover:text-white" loading={busy === "advice"} onClick={() => act({ action: "update", priceCents: l.advice!.priceCents }, `Now asking ${usd(l.advice!.priceCents)}`, "advice")}>Use this price</Button>
        </div>
      )}
      {editable ? <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Asking price" hint={`You'd receive ${usd(net)}`}><MoneyInput cents={price} onCents={setPrice} /></Field>
          <Field label="Least you'd accept" hint="After fees. Only your agent sees it."><MoneyInput cents={min} onCents={setMin} /></Field>
        </div>
        <div className="flex flex-wrap gap-2">
          {(price !== l.priceCents || min !== l.minNetCents) && <Button size="sm" variant="bid" loading={busy === "update"} disabled={!price || !min} onClick={() => act({ action: "update", priceCents: price, minNetCents: min }, "Prices updated")}>Save prices</Button>}
          {l.status === "draft" && !l.waiting && <Button size="sm" loading={busy === "publish"} onClick={() => act({ action: "publish" }, "Published. Your agent is looking for buyers.")}>Publish</Button>}
          {l.status === "withdrawn" && <Button size="sm" loading={busy === "relist"} onClick={() => act({ action: "relist" }, "Listed again")}>List again</Button>}
          <Button size="sm" variant="secondary" onClick={() => setOpen("agent")}>How it sells</Button>
          <Button size="sm" variant="secondary" onClick={() => setOpen("words")}>Edit details</Button>
          {l.status === "active" && <Button size="sm" variant="ghost" className="text-bad" loading={busy === "withdraw"} onClick={() => { if (confirm("Take this listing down? Open negotiations end.")) void act({ action: "withdraw" }, "Listing taken down"); }}>Take it down</Button>}
        </div>
        {l.waiting && <p className="text-[14px] text-ink-2">Waiting for your replacement to arrive. Then it goes live by itself.</p>}
        <RecommendPrice selected={price} onPick={setPrice} input={() => ({ title: l.title, category: l.category, productKey: l.productKey, condition: l.condition, specs: l.specs, defects: l.defects, ships: l.ships, shippingPayer: l.shippingPayer })} />
      </> : <p className="text-[14.5px] font-medium text-ink-2">{l.status === "reserved" ? "This item is in a deal, so its price and details are locked." : "This one is sold."}</p>}

      <Dialog open={open === "agent"} onOpenChange={(o) => !o && setOpen(null)} title="How your agent sells it" wide>
        <SellingTerms value={terms} onChange={setTerms} ships={l.ships} />
        <Button className="mt-6 w-full" loading={busy === "update"} disabled={terms.strategy === "deadline" && !terms.deadline} onClick={() => act({ action: "update", ...termsBody(terms) }, "Your agent has the new terms")}>Save terms</Button>
      </Dialog>
      <Dialog open={open === "words"} onOpenChange={(o) => !o && setOpen(null)} title="Edit details" wide>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const ls = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean); void act({ action: "update", title: text.title, description: text.description, defects: ls(text.defects), accessories: ls(text.accessories) }, "Details saved"); }}>
          <Field label="Title"><Input value={text.title} onChange={(e) => setText({ ...text, title: e.target.value })} minLength={3} maxLength={120} required /></Field>
          <Field label="Description"><Textarea value={text.description} onChange={(e) => setText({ ...text, description: e.target.value })} maxLength={4000} className="min-h-32" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Known defects" hint="One per line"><Textarea value={text.defects} onChange={(e) => setText({ ...text, defects: e.target.value })} /></Field>
            <Field label="What's included" hint="One per line"><Textarea value={text.accessories} onChange={(e) => setText({ ...text, accessories: e.target.value })} /></Field>
          </div>
          <Button type="submit" className="w-full" loading={busy === "update"}>Save details</Button>
        </form>
      </Dialog>
    </div>
  );
}
