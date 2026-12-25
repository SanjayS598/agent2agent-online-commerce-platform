import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Package, Star } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { mediaUrl } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { estimateValue } from "@/lib/domain/pricing";
import { dealShipping } from "@/lib/domain/shipping";
import { BOX_KEY } from "@/lib/shipping/parcel";
import { findPlace, milesApart } from "@/lib/places";
import { usd } from "@/lib/money";
import { Gallery } from "@/components/app/gallery";
import { SendAgent } from "@/components/app/send-agent";
import { OwnerListingControls } from "@/components/app/owner-listing";
import { AgentMark, Chip, UserAvatar } from "@/components/ui";
import { Swell } from "@/components/swell";
import { Odometer } from "@/components/motion";
import { NegotiationRow } from "@/components/app/negotiation-row";
import { negotiationRows } from "@/lib/server/negotiations";
import { feeFor } from "@/lib/domain/plans";
import { sellerNet } from "@/lib/domain/fees";
import { typicalSellerShipping } from "@/lib/domain/selling";
import { repriceFor } from "@/lib/domain/recommend";
import { reputationFor } from "@/lib/domain/trust";
import type { Listing, ListingPrivate } from "@/lib/domain/types";
import { ReportListing, SaveToWishlist } from "@/components/app/listing-extras";
import { ShareOffer } from "@/components/app/share-offer";
import { publicEnv } from "@/lib/env";
import { Elsewhere, type PostingView } from "@/components/app/elsewhere";
import { TalkRow, talksFor } from "@/components/app/talk-row";
import type { MarketplaceId } from "@/lib/marketplaces/catalog";
import { recordSignal } from "@/lib/recs/engine";

const COND: Record<string, string> = { new: "New", like_new: "Like new", good: "Good", fair: "Fair", poor: "Poor" };
const CONF_TONE = { high: "good", medium: "bid", low: "warn", none: "neutral" } as const;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { data } = await db().from("listings").select("title").eq("id", (await params).id).maybeSingle();
  return { title: data?.title ?? "Listing" };
}

export default async function ListingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ near?: string; miles?: string }> }) {
  const user = await requirePageUser();
  const { id } = await params, sp = await searchParams, near = typeof sp.near === "string" ? findPlace(sp.near) : null, within = Math.round(Number(sp.miles)) || 0;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: l } = await db().from("listings").select("*, agents:seller_agent_id(handle, name, reputation_score, completed_transactions)").eq("id", id).maybeSingle();
  const mine = l?.seller_user_id === user.id;
  if (!l || (l.status === "draft" && !mine) || (l.flagged && !mine)) notFound();
  const [{ data: media }, est, { data: me }, priv, { data: seller }] = await Promise.all([
    db().from("inventory_media").select("storage_path, url, position").eq("item_id", l.item_id).eq("kind", "image").order("position"),
    estimateValue(l.product_key, l.condition),
    db().from("profiles").select("lat, lng, city, region, postal_code").eq("id", user.id).single(),
    mine ? db().from("listing_private").select("*").eq("listing_id", l.id).single() : Promise.resolve({ data: null }),
    db().from("profiles").select("id, display_name, handle, avatar_path, city, region, verification_status").eq("id", l.seller_user_id).single(),
  ]);
  if (!mine) { void db().from("listings").update({ view_count: (l.view_count ?? 0) + 1 }).eq("id", l.id).then(() => {}); void recordSignal(user.id, "view", { listingId: l.id, productKey: l.product_key, category: l.category, brand: l.brand, priceCents: l.price_cents }); }
  const lp = priv.data as ListingPrivate | null;
  const [rep, { data: wish }, feeRate, sellerShip, advice] = await Promise.all([
    reputationFor(l.seller_user_id),
    db().from("wishlist_items").select("id").eq("user_id", user.id).eq("listing_id", l.id).eq("status", "watching").limit(1).maybeSingle(),
    mine ? feeFor(user.id, { pickup: !l.ships }) : 0, mine ? typicalSellerShipping(l) : 0, mine ? repriceFor(l as Listing, lp) : null,
  ]);
  const [{ data: postings }, { data: conns }] = mine ? await Promise.all([
    db().from("external_postings").select("marketplace, status, automatic, url, price_cents, last_error, offer_id").eq("listing_id", l.id),
    db().from("marketplace_connections").select("marketplace, status").eq("user_id", user.id),
  ]) : [{ data: [] }, { data: [] }];
  const talks = mine ? await talksFor(user.id, { listingId: l.id, statuses: ["your_turn", "sending", "waiting", "agreed"] }) : [];
  const images = [...(media ?? []).map(mediaUrl).filter(Boolean) as string[]];
  if (!images.length && catalogImage(l.product_key)) images.push(catalogImage(l.product_key)!);
  const dist = near ? milesApart(near, l) : me ? milesApart(me, l) : null;
  const ship = l.ships ? { cents: await dealShipping(l as unknown as Listing, user.id) } : null;
  const agent = l.agents as unknown as { handle: string; name: string; reputation_score: number; completed_transactions: number };
  const specs = Object.entries(l.specs ?? {}).filter(([k]) => k !== BOX_KEY) as [string, string | number][];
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
            <h1 className="display text-[30px] sm:text-[38px]"><Swell text={l.title} /></h1>
            <p className="display mt-4 text-[40px] text-ask"><Odometer value={usd(l.price_cents)} /></p>
            {est.cents != null && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-[13.5px] text-muted">
                Market estimate <span className="num font-medium text-ink">{usd(est.cents)}</span>
                <Chip tone={CONF_TONE[est.confidence]}>{est.confidence} confidence, {est.sampleSize} sale{est.sampleSize === 1 ? "" : "s"}</Chip>
                {vsMarket != null && Math.abs(vsMarket) >= 3 && <span className={vsMarket < 0 ? "font-medium text-good" : ""}>{vsMarket < 0 ? `${-vsMarket}% below` : `${vsMarket}% above`} market</span>}
              </p>
            )}
          </div>

          {mine ? <OwnerListingControls key={`${l.price_cents}:${l.status}:${lp?.min_net_cents}`} l={{
              id: l.id, title: l.title, description: l.description ?? "", defects: l.disclosures ?? [], accessories: l.accessories ?? [], category: l.category, productKey: l.product_key, condition: l.condition, specs: l.specs ?? {}, ships: l.ships, shippingPayer: l.shipping_payer,
              status: l.status, priceCents: l.price_cents, minNetCents: lp?.min_net_cents ?? sellerNet(lp?.min_price_cents ?? l.price_cents, feeRate, sellerShip), feeRate, sellerShippingCents: sellerShip, waiting: !!lp?.publish_after_mission && l.status === "draft", advice,
              terms: { strategy: l.strategy === "auto_reduce" ? "balanced" : l.strategy, deadline: l.deadline_at?.slice(0, 10) ?? "", autoSell: !!lp?.auto_sell, allowAutoReduce: !!lp?.allow_auto_reduce, everyHours: l.auto_reduce?.every_hours ?? 168, stepPct: l.auto_reduce?.step_pct ?? 5, maxReductionPct: lp?.max_reduction_pct || 15, allowShippingNegotiation: !!lp?.allow_shipping_negotiation, comparableRequiresApproval: !!lp?.comparable_requires_approval },
            }} />
            : l.status === "active" ? <div className="flex flex-wrap gap-2"><div className="min-w-[200px] flex-1"><SendAgent listingId={l.id} title={l.title} priceCents={l.price_cents} estimateCents={est.cents} shippingCents={ship?.cents ?? 0} near={near && l.local_pickup ? { label: near.label, miles: within >= 1 && within <= 500 ? within : undefined } : undefined} /></div><SaveToWishlist listingId={l.id} saved={wish?.id ?? null} /></div>
            : <p className="rounded-[12px] bg-surface px-4 py-3 text-[14px] text-ink-2">This item is in a deal with another buyer. <Link href={`/missions/new?title=${encodeURIComponent(l.title)}${l.product_key ? `&productKey=${l.product_key}` : ""}`} className="font-medium underline">Have your agent find another</Link></p>}

          <div className="grid grid-cols-2 gap-3 text-[13.5px]">
            {l.local_pickup && <div className="flex gap-2.5 rounded-[14px] border border-line p-3.5"><MapPin className="mt-0.5 size-4 shrink-0" /><div><p className="font-medium">Local pickup</p><p className="text-muted">{l.city}{dist != null ? `, ${Math.round(dist)} mi ${near ? `from ${near.label}` : "away"}` : ""}</p></div></div>}
            {l.ships && <div className="flex gap-2.5 rounded-[14px] border border-line p-3.5"><Package className="mt-0.5 size-4 shrink-0" /><div><p className="font-medium">Ships</p><p className="num text-muted">{l.shipping_payer === "seller" ? "Free shipping" : ship ? `About ${usd(ship.cents)}` : "Rate at checkout"}</p></div></div>}
          </div>

          {seller && (
            <Link href={`/profile/${seller.handle ?? seller.id}`} className="group flex items-center gap-3 rounded-[14px] border border-line p-3.5 transition-colors hover:border-line-2">
              <UserAvatar name={seller.display_name} src={seller.avatar_path ? `/api/media/${seller.avatar_path}` : null} size={40} />
              <div className="min-w-0 flex-1"><p className="text-[12.5px] text-muted">{mine ? "You're selling this" : "Seller"}</p><p className="truncate text-[14.5px] font-semibold "><span className="meet-line">{seller.display_name}</span>{seller.verification_status === "verified" && <Chip tone="good" className="ml-2 align-middle">Verified</Chip>}</p></div>
              {(seller.city || seller.region) && <p className="text-[13px] text-muted">{[seller.city, seller.region].filter(Boolean).join(", ")}</p>}
            </Link>
          )}
          <div className="flex items-center gap-3 rounded-[14px] border border-line p-3.5">
            <AgentMark handle={agent.handle} size={36} />
            <div className="flex-1"><p className="text-[14px] font-semibold">{agent.name}</p><p className="text-[12.5px] text-muted">Your agent deals with this one, not with the seller</p></div>
            <p className="num flex items-center gap-1 text-[13.5px] font-bold"><Star className="size-3.5 fill-ink" />{Number(rep.rating).toFixed(1)}<span className="font-medium text-ink-2">{`, ${rep.completed} deal${rep.completed === 1 ? "" : "s"}`}</span></p>
          </div>
          {!mine && <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13.5px] text-ink-2">{l.accepts_returns ? "Returns accepted within 14 days." : "No returns, unless it isn't as described."} Ships within {l.handling_days ?? 2} day{l.handling_days === 1 ? "" : "s"}.</p>
            <ReportListing listingId={l.id} />
          </div>}
        </div>
      </div>

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          {l.description && <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">About this item</h2><p className="max-w-[68ch] whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2">{l.description}</p></section>}
          {l.accessories?.length > 0 && <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">What&apos;s included</h2><ul className="snap flex flex-wrap gap-2">{l.accessories.map((a: string) => <li key={a} className="rounded-full bg-surface px-4 py-2 text-[14px] font-semibold">{a}</li>)}</ul></section>}
          {l.disclosures?.length > 0 && (
            <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Disclosed by the seller</h2>
              <ul className="space-y-2">{l.disclosures.map((d: string) => <li key={d} className="rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[14px] text-ink">{d}</li>)}</ul></section>
          )}
          {l.faq?.length > 0 && (
            <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Questions agents asked</h2>
              <dl className="divide-y divide-line border-y border-line">{(l.faq as { q: string; a: string }[]).slice(0, 10).map((f, i) => <div key={i} className="py-3"><dt className="text-[14px] font-medium">{f.q}</dt><dd className="mt-0.5 text-[14px] text-muted">{f.a}</dd></div>)}</dl></section>
          )}
        </div>
        {specs.length > 0 && (
          <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Specs</h2>
            <dl className="divide-y divide-line border-y border-line">{specs.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-2.5 text-[14px]"><dt className="capitalize text-muted">{k.replace(/_/g, " ").replace(/\bgb\b/i, "(GB)").replace(/\bin\b/, "(in)")}</dt><dd className="num text-right font-medium">{String(v)}</dd></div>)}</dl></section>
        )}
      </div>

      {mine && l.status === "active" && !l.flagged && <div className="mt-12"><ShareOffer url={`${publicEnv.appUrl.replace(/\/$/, "")}/offer/${l.id}`} title={l.title} /></div>}
      {mine && l.status !== "draft" && (
        <div className="mt-12"><Elsewhere postings={(postings ?? []) as PostingView[]} sites={(conns ?? []).map((c) => c.marketplace as MarketplaceId)} ebayConnected={!!conns?.some((c) => c.marketplace === "ebay" && c.status === "active")}
          item={{ id: l.id, title: l.title, description: l.description ?? "", accessories: l.accessories ?? [], defects: l.disclosures ?? [], priceCents: l.price_cents, status: l.status, photos: (media ?? []).filter((x) => x.storage_path).map(mediaUrl).filter(Boolean) as string[], brand: l.brand, model: l.model, specs: l.specs ?? {} }} /></div>
      )}

      {talks.length > 0 && <section className="mt-12"><h2 className="wide mb-2 text-[20px] font-bold leading-tight">Buyers on other marketplaces</h2><div className="snap -mx-3">{talks.map((t) => <TalkRow key={t.id} t={t} />)}</div></section>}
      {mine && negs.length > 0 && (
        <section className="mt-12"><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Buyers' agents yours is talking to</h2><div className="-mx-3 divide-y divide-line">{negs.map((n) => <NegotiationRow key={n.id} n={n} />)}</div></section>
      )}
    </div>
  );
}
