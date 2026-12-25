import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Package } from "lucide-react";
import { db } from "@/lib/supabase/admin";
import { publicEnv } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { reputationFor } from "@/lib/domain/trust";
import { catalogImage, CONDITION_LABEL, type Condition } from "@/lib/catalog";
import { mediaUrl } from "@/lib/server/queries";
import { usd } from "@/lib/money";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { Swell } from "@/components/swell";
import { Button, Chip, UserAvatar } from "@/components/ui";
import { Gallery } from "@/components/app/gallery";
import { OfferForm } from "@/components/offer-form";

/** What anyone holding the link may see. Named columns only, so nothing private can slip in with a new one. */
const load = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data: l } = await db().from("listings").select("id, item_id, seller_user_id, title, description, category, condition, price_cents, status, flagged, ships, local_pickup, shipping_payer, city, region, accessories, disclosures, product_key, accepts_returns").eq("id", id).maybeSingle();
  if (!l || l.flagged || l.status === "draft") return null;
  const [{ data: media }, { data: seller }] = await Promise.all([
    db().from("inventory_media").select("storage_path, url, position").eq("item_id", l.item_id).eq("kind", "image").order("position"),
    db().from("profiles").select("display_name, avatar_path, suspended_at, deleted_at").eq("id", l.seller_user_id).single(),
  ]);
  if (!seller || seller.suspended_at || seller.deleted_at) return null;
  const images = (media ?? []).map(mediaUrl).filter(Boolean) as string[], stock = catalogImage(l.product_key);
  return { l, images: images.length ? images : stock ? [stock] : [], seller: { name: (seller.display_name || "The seller").split(" ")[0], avatar: seller.avatar_path ? `/api/media/${seller.avatar_path}` : null } };
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const x = await load((await params).id);
  if (!x) return { title: "Listing not found", robots: { index: false } };
  const open = x.l.status === "active", title = open ? `${x.l.title}, ${usd(x.l.price_cents)}` : x.l.title, description = open ? `Name your price. ${x.seller.name}'s agent answers right away.` : "This one is no longer available.";
  // Sellers share these with people they're talking to, so they stay out of search engines.
  return { title, description, robots: { index: false }, openGraph: { title, description, type: "website", siteName: "Amidly", url: `${publicEnv.appUrl}/offer/${x.l.id}`, images: x.images[0] ? [{ url: new URL(x.images[0], publicEnv.appUrl).toString() }] : [] }, twitter: { card: "summary_large_image" } };
}

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const x = await load((await params).id);
  if (!x) notFound();
  const { l, images, seller } = x, [user, rep] = await Promise.all([getSessionUser(), reputationFor(l.seller_user_id)]);
  const mine = user?.id === l.seller_user_id, open = l.status === "active";
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1240px] px-5 pb-24 pt-8 sm:px-8 sm:pt-12">
        {mine && <p className="mb-8 rounded-[14px] bg-bid-soft px-4 py-3 text-[14.5px] font-semibold">This is what buyers see. <Link href={`/marketplace/${l.id}`} className="underline underline-offset-2">Back to your listing</Link></p>}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          {images.length ? <Gallery images={images} title={l.title} /> : <div aria-hidden className="wide hidden aspect-[4/3] items-center justify-center rounded-[32px] bg-surface text-[80px] font-bold text-ink/15 lg:flex">{l.title.split(/\s+/).slice(0, 2).map((w: string) => w[0]?.toUpperCase()).join("")}</div>}
          <div className="space-y-6">
            <div>
              <Chip>{CONDITION_LABEL[l.condition as Condition]}</Chip>
              <h1 className="display mt-3 text-[32px] sm:text-[42px]"><Swell text={l.title} /></h1>
              <p className="display num mt-4 text-[40px] text-ask">{usd(l.price_cents)}</p>
            </div>
            {!open ? (
              <div className="rounded-[var(--radius-panel)] border-2 border-ink p-5 sm:p-6"><h2 className="wide text-[22px] font-bold leading-tight">{l.status === "reserved" ? "Someone got there first" : "This one's gone"}</h2><p className="mb-5 mt-2 text-[15px] text-ink-2">{l.status === "reserved" ? "It's in a deal with another buyer. Your agent can look for one like it." : "It isn't for sale any more. Your agent can look for one like it."}</p><Button href={user ? `/missions/new?title=${encodeURIComponent(l.title)}` : "/signup"} variant="bid" size="lg">Find me another</Button></div>
            ) : <OfferForm listingId={l.id} title={l.title} seller={seller.name} askCents={l.price_cents} who={mine ? "seller" : !user ? "guest" : user.onboarded ? "member" : "new"} />}
            <div className="grid grid-cols-2 gap-3 text-[14px]">
              {l.local_pickup && <div className="flex gap-2.5 rounded-[14px] border border-line p-3.5"><MapPin className="mt-0.5 size-4 shrink-0" /><div><p className="font-bold">Local pickup</p><p className="text-ink-2">{[l.city, l.region].filter(Boolean).join(", ")}</p></div></div>}
              {l.ships && <div className="flex gap-2.5 rounded-[14px] border border-line p-3.5"><Package className="mt-0.5 size-4 shrink-0" /><div><p className="font-bold">Ships</p><p className="text-ink-2">{l.shipping_payer === "seller" ? "Free shipping" : l.shipping_payer === "split" ? "Shipping is split" : "You pay the carrier's price"}</p></div></div>}
            </div>
            <div className="flex items-center gap-3"><UserAvatar name={seller.name} src={seller.avatar} size={44} /><div><p className="text-[15px] font-bold">Sold by {seller.name}</p><p className="num text-[14px] text-ink-2">{rep.completed ? `Rated ${Number(rep.rating).toFixed(1)} over ${rep.completed} deal${rep.completed === 1 ? "" : "s"}` : "New to Amidly"}. {l.accepts_returns ? "Returns within 14 days." : "No returns, unless it isn't as described."}</p></div></div>
          </div>
        </div>
        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          {l.description && <section><h2 className="wide mb-3 text-[22px] font-bold leading-tight">About this item</h2><p className="max-w-[68ch] whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink-2">{l.description}</p></section>}
          <div className="space-y-8">
            {l.accessories?.length > 0 && <section><h2 className="wide mb-3 text-[22px] font-bold leading-tight">What&apos;s included</h2><ul className="flex flex-wrap gap-2">{l.accessories.map((a: string) => <li key={a} className="rounded-full bg-surface px-4 py-2 text-[14px] font-semibold">{a}</li>)}</ul></section>}
            {l.disclosures?.length > 0 && <section><h2 className="wide mb-3 text-[22px] font-bold leading-tight">Disclosed by the seller</h2><ul className="space-y-2">{l.disclosures.map((d: string) => <li key={d} className="rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[14px]">{d}</li>)}</ul></section>}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
