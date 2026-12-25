"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, usd } from "@/lib/client/api";
import { listingLink } from "@/lib/marketplaces/catalog";
import { Button, Dialog, Field, Input, MoneyInput } from "@/components/ui";
import { MarketplaceTile } from "./marketplace-tile";

/** Found on Facebook, OfferUp or anywhere else we know: the agent takes the negotiation from the link and the price. */
export function PasteListing({ title: wanted = "", maxCents = null, variant = "secondary", children = "Paste a listing" }: { title?: string; maxCents?: number | null; variant?: "primary" | "secondary" | "bid"; children?: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(""), [title, setTitle] = useState(wanted), [price, setPrice] = useState<number | null>(null), [ship, setShip] = useState<number | null>(null), [max, setMax] = useState<number | null>(maxCents);
  const site = listingLink(url), wrong = url.trim().length > 8 && !site;
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { const r = await api<{ href: string }>("/api/outside", { body: { side: "pasted", url, title, priceCents: price, shippingCents: ship, maxTotalCents: max } }); router.push(r.href); } catch { setBusy(false); }
  }
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>{children}</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Haggle for a listing you found" description="Paste the link from Facebook Marketplace, eBay, OfferUp, Craigslist or another site. Your agent works out every price and writes every message, then tells you where it ended up.">
        <form onSubmit={go} className="space-y-4">
          <Field label="Link" error={wrong ? "We don't know that site, or that isn't a link to one listing." : undefined}><Input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://www.facebook.com/marketplace/item/…" required maxLength={2000} /></Field>
          {site && <p className="flex items-center gap-2.5 text-[14.5px] font-bold"><MarketplaceTile id={site.id} className="size-7" />{site.name}</p>}
          <Field label="What is it?"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Herman Miller Aeron, size B" required minLength={3} maxLength={160} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Asking price"><MoneyInput cents={price} onCents={setPrice} /></Field><Field label="Shipping" hint="Leave empty for pickup"><MoneyInput cents={ship} onCents={setShip} /></Field></div>
          <Field label="The most you'd pay" hint={`${ship ? `Including ${usd(ship)} shipping. ` : ""}The seller never sees this.`}><MoneyInput cents={max} onCents={setMax} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" variant="bid" loading={busy} disabled={!site || !price || !max || title.trim().length < 3}>Start negotiating</Button></div>
        </form>
      </Dialog>
    </>
  );
}
