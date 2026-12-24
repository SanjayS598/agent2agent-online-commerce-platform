"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { api, usd } from "@/lib/client/api";
import { Button, Dialog, Field, MoneyInput } from "@/components/ui";
import type { MarketplaceId } from "@/lib/marketplaces/catalog";
import { ItemImage } from "./item-image";
import { MarketplaceTile } from "./marketplace-tile";

export interface OutsideView { ref: { key: string; externalId: string } | { offerId: string }; id: string; market: string; site: string; title: string; priceCents: number; shippingCents: number | null; condition: string | null; takesOffers: boolean; image: string | null; url: string; reason?: string; maxCents?: number | null }

/** A listing on another marketplace. The agent goes after it the same way, as far as that site lets it. */
export function OutsideCard({ o }: { o: OutsideView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const total = o.priceCents + (o.shippingCents ?? 0);
  const [max, setMax] = useState<number | null>(o.maxCents && o.maxCents < total ? o.maxCents : total);
  async function go() {
    setBusy(true);
    try { const r = await api<{ href: string }>("/api/outside", { body: { side: "buyer", ...o.ref, maxTotalCents: max } }); router.push(r.href); } catch { setBusy(false); }
  }
  return (
    <div className="group flex min-w-0 flex-col">
      <a href={o.url} target="_blank" rel="noopener noreferrer nofollow" className="block">
        <div className="seam seam-scroll relative aspect-[4/3.6] overflow-hidden rounded-[14px] bg-surface transition-[border-radius] duration-500 ease-[var(--ease-out-quint)] group-hover:rounded-[44px_8px_44px_8px]">
          <ItemImage src={o.image} title={o.title} imgClassName="transition-transform duration-700 ease-[var(--ease-out-quint)] group-hover:scale-[1.06]" />
          <span className="absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-[10px] bg-paper py-1 pl-1 pr-2.5 text-[12.5px] font-bold text-ink shadow-sm"><MarketplaceTile id={o.market as MarketplaceId} className="size-6" />{o.site}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-x-3">
          <p className="thicken line-clamp-2 min-w-0 flex-1 basis-[110px] text-[15px] font-semibold leading-snug">{o.title}</p>
          <p className="num wide shrink-0 text-[17px] font-bold leading-tight">{usd(o.priceCents)}</p>
        </div>
      </a>
      <p className="mt-1 text-[13px] text-ink-2">{[o.condition, o.shippingCents === null ? null : o.shippingCents ? `${usd(o.shippingCents)} shipping` : "free shipping"].filter(Boolean).join(", ")}</p>
      {o.reason && <p className="mt-1 text-[13px] font-semibold text-bid">{o.reason}</p>}
      <div className="mt-auto pt-3">
        {o.takesOffers ? <Button size="sm" variant="bid" className="w-full" onClick={() => setOpen(true)}>Have my agent haggle</Button>
          : <a href={o.url} target="_blank" rel="noopener noreferrer nofollow" className="flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border-2 border-line-2 text-[13.5px] font-semibold hover:border-ink">Buy on {o.site}<ExternalLink className="size-3.5" strokeWidth={2.4} /></a>}
      </div>
      <Dialog open={open} onOpenChange={setOpen} title={`Haggle for it on ${o.site}`} description={`Your agent picks the price and writes every message. An offer on ${o.site} is your word to buy, so you press send there and tell your agent what comes back.`}>
        <div className="space-y-4">
          <p className="text-[15px] font-bold">{o.title}</p>
          <Field label="The most you'd pay" hint={`${o.shippingCents ? `Including ${usd(o.shippingCents)} shipping. ` : ""}Listed at ${usd(o.priceCents)}. ${o.site} may add tax. The seller never sees your limit.`}><MoneyInput cents={max} onCents={setMax} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="bid" loading={busy} disabled={!max} onClick={go}>Write the first offer</Button></div>
        </div>
      </Dialog>
    </div>
  );
}
export function OutsideGrid({ items, cols = "grid-cols-2 md:grid-cols-3 lg:grid-cols-4" }: { items: OutsideView[]; cols?: string }) {
  return <div className={`grid gap-x-4 gap-y-8 ${cols}`}>{items.map((o) => <OutsideCard key={`${o.site}:${o.id}`} o={o} />)}</div>;
}
