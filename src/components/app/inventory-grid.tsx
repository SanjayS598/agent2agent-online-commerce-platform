"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Plus, Tag } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { Button, Chip, Dialog, Field, Input, MoneyInput, Select, EmptyState } from "@/components/ui";
import { SellForm, type SellPrefill } from "./sell-form";
import { ItemImage } from "./item-image";

export type Item = { id: string; title: string; category: string; condition: string; product_key: string | null; visibility: string; estimated_value_cents: number | null; estimate_confidence: string | null; attractive_offer_cents: number | null; purchase_price_cents: number | null; image: string | null; listing_id: string | null; is_seeded: boolean; demand: number };
const CONF: Record<string, "good" | "bid" | "warn" | "neutral"> = { high: "good", medium: "bid", low: "warn", none: "neutral" };

export function InventoryGrid({ items, categories, sellPrefill }: { items: Item[]; categories: { slug: string; name: string }[]; sellPrefill?: string }) {
  const router = useRouter();
  const [sell, setSell] = useState<SellPrefill | null>(null);
  const [adding, setAdding] = useState(false);
  const [offer, setOffer] = useState<Item | null>(null);
  useEffect(() => { if (sellPrefill) setSell({ title: sellPrefill }); }, [sellPrefill]);

  async function hide(i: Item) { await api(`/api/inventory/${i.id}`, { method: "PATCH", body: { action: "visibility", visibility: "private" } }); toast.success("Hidden from other agents"); router.refresh(); }
  return (
    <>
      <div className="mb-6 flex flex-wrap gap-2">
        <Button onClick={() => setAdding(true)}><Plus className="size-4" />Add something you own</Button>
        <Button variant="secondary" onClick={() => setSell({})}><Tag className="size-4" />Sell something new</Button>
      </div>
      {!items.length ? <EmptyState title="Your inventory is empty" body="Add things you own and your agent tracks what they're worth, and tells you when someone wants one. You can also snap a photo in the chat." /> : (
        <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((i) => (
            <div key={i.id} className="group">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[14px] bg-surface">
                <ItemImage src={i.image} title={i.title} />
                <div className="absolute left-2.5 top-2.5 flex gap-1.5">
                  {i.visibility === "listed" ? <Chip tone="ink">Listed</Chip> : i.visibility === "discoverable" ? <Chip tone="bid">Open to offers</Chip> : <Chip className="bg-paper/90">Private</Chip>}
                  {i.demand > 0 && <Chip tone="good">{i.demand} looking</Chip>}
                </div>
              </div>
              <div className="mt-3 flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="truncate text-[14.5px] font-semibold">{i.title}</p><p className="text-[12.5px] capitalize text-muted">{i.condition.replace("_", " ")}{i.purchase_price_cents ? `, paid ${usd(i.purchase_price_cents)}` : ""}</p></div>
                <div className="text-right">
                  <p className="num text-[15px] font-semibold">{usd(i.estimated_value_cents)}</p>
                  {i.estimate_confidence && <Chip tone={CONF[i.estimate_confidence]} className="mt-1 h-5 text-[11px]">{i.estimate_confidence}</Chip>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {i.listing_id ? <Button size="sm" variant="secondary" href={`/marketplace/${i.listing_id}`}>View listing</Button>
                  : <Button size="sm" onClick={() => setSell({ itemId: i.id, title: i.title, category: i.category, condition: i.condition, productKey: i.product_key, estimateCents: i.estimated_value_cents, image: i.image })}>Sell</Button>}
                {i.visibility === "private" && <Button size="sm" variant="secondary" onClick={() => setOffer(i)}><Eye className="size-3.5" />Open to offers</Button>}
                {i.visibility === "discoverable" && <Button size="sm" variant="ghost" onClick={() => hide(i)}><EyeOff className="size-3.5" />Hide</Button>}
                {i.visibility !== "listed" && <Link href={`/missions/new?kind=trade&item=${i.id}`} className="inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-medium text-ink-2 hover:bg-surface">Trade</Link>}
              </div>
            </div>
          ))}
        </div>
      )}
      <Dialog open={!!sell} onOpenChange={(o) => !o && setSell(null)} title={sell?.itemId ? `Sell ${sell.title}` : "Sell something"} description="Your agent handles questions and offers. You stay in control of the minimum." wide>
        {sell && <SellForm prefill={sell} categories={categories} onDone={() => setSell(null)} />}
      </Dialog>
      <AddItem open={adding} onOpenChange={setAdding} categories={categories} />
      <OpenToOffers item={offer} onClose={() => setOffer(null)} />
    </>
  );
}

function AddItem({ open, onOpenChange, categories }: { open: boolean; onOpenChange: (o: boolean) => void; categories: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [title, setTitle] = useState(""); const [category, setCategory] = useState(""); const [condition, setCondition] = useState("good"); const [paid, setPaid] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add something you own" description="Private by default. Your agent estimates its value from recent sales.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { const r = await api<{ estimate: { cents: number | null } }>("/api/inventory", { body: { title, category: category || undefined, condition, purchasePriceCents: paid } }); toast.success(r.estimate.cents ? `Added. Worth about ${usd(r.estimate.cents)}.` : "Added"); onOpenChange(false); setTitle(""); router.refresh(); } finally { setBusy(false); } }}>
        <Field label="What is it?"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sony WH-1000XM5 headphones" required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Detect it</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
          <Field label="Condition"><Select value={condition} onChange={(e) => setCondition(e.target.value)}>{[["new", "New"], ["like_new", "Like new"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        </div>
        <Field label="What you paid" hint="Optional. Helps your agent judge a good offer."><MoneyInput cents={paid} onCents={setPaid} /></Field>
        <Button type="submit" className="w-full" loading={busy}>Add to inventory</Button>
      </form>
    </Dialog>
  );
}

function OpenToOffers({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const router = useRouter();
  const [price, setPrice] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (item) setPrice(item.estimated_value_cents ? Math.round(item.estimated_value_cents * 1.1 / 500) * 500 : null); }, [item]);
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title="Open to offers" description="Buyers' agents can see this item exists, but not who you are. You're only notified when someone wants it at your number.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api(`/api/inventory/${item!.id}`, { method: "PATCH", body: { action: "visibility", visibility: "discoverable", attractiveOfferCents: price } }); toast.success("Other agents can now find it"); onClose(); router.refresh(); } finally { setBusy(false); } }}>
        <Field label="Tell me when someone offers at least"><MoneyInput cents={price} onCents={setPrice} /></Field>
        <Button type="submit" className="w-full" loading={busy}>Make discoverable</Button>
      </form>
    </Dialog>
  );
}
