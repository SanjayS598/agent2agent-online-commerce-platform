import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Package, Star } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { mediaUrl } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { estimateValue } from "@/lib/domain/pricing";
import { estimateShipping } from "@/lib/shipping/provider";
import { miles } from "@/lib/domain/matching";
import { usd } from "@/lib/money";
import { Gallery } from "@/components/app/gallery";
import { SendAgent } from "@/components/app/send-agent";
import { OwnerListingControls } from "@/components/app/owner-listing";
import { AgentMark, Chip, UserAvatar } from "@/components/ui";
import { NegotiationRow } from "@/components/app/negotiation-row";
import { negotiationRows } from "@/lib/server/negotiations";
import { recordSignal } from "@/lib/recs/engine";

const COND: Record<string, string> = { new: "New", like_new: "Like new", good: "Good", fair: "Fair", poor: "Poor" };
const CONF_TONE = { high: "good", medium: "bid", low: "warn", none: "neutral" } as const;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { data } = await db().from("listings").select("title").eq("id", (await params).id).maybeSingle();
  return { title: data?.title ?? "Listing" };
}

export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: l } = await db().from("listings").select("*, agents:seller_agent_id(handle, name, reputation_score, completed_transactions)").eq("id", id).maybeSingle();
  const mine = l?.seller_user_id === user.id;
  if (!l || (l.status === "draft" && !mine) || (l.flagged && !mine)) notFound();
  const [{ data: media }, est, { data: me }, priv, { data: seller }] = await Promise.all([
    db().from("inventory_media").select("storage_path, url, position").eq("item_id", l.item_id).eq("kind", "image").order("position"),
    estimateValue(l.product_key, l.condition),
    db().from("profiles").select("lat, lng, postal_code").eq("id", user.id).single(),
    mine ? db().from("listing_private").select("min_price_cents, auto_sell").eq("listing_id", l.id).single() : Promise.resolve({ data: null }),
    db().from("profiles").select("id, display_name, handle, avatar_path, city, region").eq("id", l.seller_user_id).single(),
  ]);
  if (!mine) { void db().from("listings").update({ view_count: (l.view_count ?? 0) + 1 }).eq("id", l.id).then(() => {}); void recordSignal(user.id, "view", { listingId: l.id, productKey: l.product_key, category: l.category, brand: l.brand, priceCents: l.price_cents }); }
  const images = [...(media ?? []).map(mediaUrl).filter(Boolean) as string[]];
  if (!images.length && catalogImage(l.product_key)) images.push(catalogImage(l.product_key)!);
  const dist = miles(me?.lat ?? null, me?.lng ?? null, l.lat, l.lng);
  const ship = l.ships ? { cents: await estimateShipping(l.postal_code, me?.postal_code ?? null, l.weight_oz ?? 48) } : null;
  const agent = l.agents as unknown as { handle: string; name: string; reputation_score: number; completed_transactions: number };
  const specs = Object.entries(l.specs ?? {}) as [string, string | number][];
  const negs = mine ? (await negotiationRows(user.id, { limit: 20 })).filter((n) => n.title === l.title) : [];
  const vsMarket = est.cents ? Math.round(((l.price_cents - est.cents) / est.cents) * 100) : null;

  return (
    <div>
      <Link href="/marketplace" className="mb-6 inline-block text-[13.5px] font-medium text-muted hover:text-ink">Marketplace</Link>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Gallery images={images} title={l.title} />
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Chip>{COND[l.condition]}</Chip>
              {l.status !== "active" && <Chip tone="warn">{l.status === "reserved" ? "In a deal" : l.status}</Chip>}
              {l.is_seeded && <Chip>Demo listing</Chip>}
            </div>
            <h1 className="display text-[32px] sm:text-[40px]">{l.title}</h1>
            <p className="num wide mt-4 text-[34px] font-semibold">{usd(l.price_cents)}</p>
            {est.cents != null && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-[13.5px] text-muted">
                Market estimate <span className="num font-medium text-ink">{usd(est.cents)}</span>
                <Chip tone={CONF_TONE[est.confidence]}>{est.confidence} confidence, {est.sampleSize} sale{est.sampleSize === 1 ? "" : "s"}</Chip>
                {vsMarket != null && Math.abs(vsMarket) >= 3 && <span className={vsMarket < 0 ? "font-medium text-good" : ""}>{vsMarket < 0 ? `${-vsMarket}% below` : `${vsMarket}% above`} market</span>}
              </p>
            )}
          </div>

          {mine ? <OwnerListingControls id={l.id} status={l.status} priceCents={l.price_cents} minCents={priv.data?.min_price_cents ?? l.price_cents} autoSell={!!priv.data?.auto_sell} />
            : l.status === "active" ? <SendAgent listingId={l.id} title={l.title} priceCents={l.price_cents} estimateCents={est.cents} shippingCents={ship?.cents ?? 0} />
            : <p className="rounded-[12px] bg-surface px-4 py-3 text-[14px] text-ink-2">This item is in a deal with another buyer. <Link href={`/missions/new?title=${encodeURIComponent(l.title)}${l.product_key ? `&productKey=${l.product_key}` : ""}`} className="font-medium underline">Have your agent find another</Link></p>}

          <div className="grid grid-cols-2 gap-3 text-[13.5px]">
            {l.local_pickup && <div className="flex gap-2.5 rounded-[14px] border border-line p-3.5"><MapPin className="mt-0.5 size-4 shrink-0" /><div><p className="font-medium">Local pickup</p><p className="text-muted">{l.city}{dist != null ? `, ${Math.round(dist)} mi away` : ""}</p></div></div>}
            {l.ships && <div className="flex gap-2.5 rounded-[14px] border border-line p-3.5"><Package className="mt-0.5 size-4 shrink-0" /><div><p className="font-medium">Ships</p><p className="num text-muted">{l.shipping_payer === "seller" ? "Free shipping" : ship ? `About ${usd(ship.cents)}` : "Rate at checkout"}</p></div></div>}
          </div>

          {seller && (
            <Link href={`/profile/${seller.handle ?? seller.id}`} className="group flex items-center gap-3 rounded-[14px] border border-line p-3.5 transition-colors hover:border-line-2">
              <UserAvatar name={seller.display_name} src={seller.avatar_path ? `/api/media/${seller.avatar_path}` : null} size={40} />
              <div className="min-w-0 flex-1"><p className="text-[12.5px] text-muted">{mine ? "You're selling this" : "Seller"}</p><p className="truncate text-[14.5px] font-semibold group-hover:underline">{seller.display_name}</p></div>
              {(seller.city || seller.region) && <p className="text-[13px] text-muted">{[seller.city, seller.region].filter(Boolean).join(", ")}</p>}
            </Link>
          )}
          <div className="flex items-center gap-3 rounded-[14px] border border-line p-3.5">
            <AgentMark handle={agent.handle} size={36} />
            <div className="flex-1"><p className="text-[14px] font-semibold">{agent.name}</p><p className="text-[12.5px] text-muted">Represents the seller</p></div>
            <p className="num flex items-center gap-1 text-[13.5px] font-medium"><Star className="size-3.5 fill-ink" />{`${Number(agent.reputation_score).toFixed(1)}`}<span className="font-normal text-muted">{`, ${agent.completed_transactions} deals`}</span></p>
          </div>
        </div>
      </div>

      <div className="mt-14 grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          {l.description && <section><h2 className="wide mb-3 text-[19px] font-semibold">About this item</h2><p className="max-w-[68ch] whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2">{l.description}</p></section>}
          {l.disclosures?.length > 0 && (
            <section><h2 className="wide mb-3 text-[19px] font-semibold">Disclosed by the seller</h2>
              <ul className="space-y-2">{l.disclosures.map((d: string) => <li key={d} className="rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[14px] text-ink">{d}</li>)}</ul></section>
          )}
          {l.faq?.length > 0 && (
            <section><h2 className="wide mb-3 text-[19px] font-semibold">Questions agents asked</h2>
              <dl className="divide-y divide-line border-y border-line">{(l.faq as { q: string; a: string }[]).slice(0, 10).map((f, i) => <div key={i} className="py-3"><dt className="text-[14px] font-medium">{f.q}</dt><dd className="mt-0.5 text-[14px] text-muted">{f.a}</dd></div>)}</dl></section>
          )}
        </div>
        {specs.length > 0 && (
          <section><h2 className="wide mb-3 text-[19px] font-semibold">Specs</h2>
            <dl className="divide-y divide-line border-y border-line">{specs.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-2.5 text-[14px]"><dt className="capitalize text-muted">{k.replace(/_/g, " ").replace(/\bgb\b/i, "(GB)").replace(/\bin\b/, "(in)")}</dt><dd className="num text-right font-medium">{String(v)}</dd></div>)}</dl></section>
        )}
      </div>

      {mine && negs.length > 0 && (
        <section className="mt-14"><h2 className="wide mb-3 text-[19px] font-semibold">Buyers your agent is talking to</h2><div className="-mx-3 divide-y divide-line">{negs.map((n) => <NegotiationRow key={n.id} n={n} />)}</div></section>
      )}
    </div>
  );
}
