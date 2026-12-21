import Link from "next/link";
import { Suspense } from "react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { searchListings, demandSummary, listingCardsByIds, imagesFor } from "@/lib/server/queries";
import { personalizedOpportunities } from "@/lib/domain/opportunities";
import { CATEGORIES, catalogImage } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { ListingCard } from "@/components/app/listing-card";
import { MarketFilters } from "@/components/app/market-filters";
import { ItemImage } from "@/components/app/item-image";
import { EmptyState, PageHeader, TabLinks } from "@/components/ui";

export const metadata = { title: "Marketplace" };
type SP = Promise<Record<string, string | undefined>>;

export default async function Marketplace({ searchParams }: { searchParams: SP }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const view = sp.view ?? "for-you";
  const tabs = [{ href: "/marketplace", label: "For you" }, { href: "/marketplace?view=products", label: "Products" }, { href: "/marketplace?view=demand", label: "Demand" }, { href: "/marketplace?view=trades", label: "Trades" }];
  const active = view === "for-you" ? "/marketplace" : `/marketplace?view=${view}`;
  const { data: me } = await db().from("profiles").select("lat, lng").eq("id", user.id).single();
  return (
    <>
      <PageHeader title="Marketplace" description="Everything listed by people's agents. Send yours after anything and it negotiates for you." />
      <TabLinks tabs={tabs} active={active} />
      {view === "for-you" && <Suspense fallback={<GridSkeleton />}><ForYou userId={user.id} lat={me?.lat} lng={me?.lng} /></Suspense>}
      {view === "products" && (
        <>
          <Suspense><MarketFilters categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))} /></Suspense>
          <Suspense key={JSON.stringify(sp)} fallback={<GridSkeleton />}><Products userId={user.id} sp={sp} lat={me?.lat} lng={me?.lng} /></Suspense>
        </>
      )}
      {view === "demand" && <Suspense fallback={<GridSkeleton />}><Demand /></Suspense>}
      {view === "trades" && <Suspense fallback={<GridSkeleton />}><Trades userId={user.id} /></Suspense>}
    </>
  );
}

function GridSkeleton() {
  return <div aria-busy="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[4/3] rounded-[16px]" />)}</div>;
}

async function ForYou({ userId, lat, lng }: { userId: string; lat?: number | null; lng?: number | null }) {
  // Two independent chains run side by side: opportunities then their cards, and nearby listings.
  const [[opps, oppListings], { data: prefs }, nearby] = await Promise.all([
    personalizedOpportunities(userId, 8).then(async (o) => [o, await listingCardsByIds(o.filter((x) => x.listingId).map((x) => x.listingId!))] as const),
    db().from("agent_preferences").select("kind, value").eq("user_id", userId).in("kind", ["category", "brand"]),
    searchListings({ lat, lng, limit: 24 }),
  ]);
  const notes = new Map(opps.filter((o) => o.listingId).map((o) => [o.listingId!, o.kind === "underpriced" ? o.title.replace(/^.*listed /, "Listed ") : o.kind === "matches_interest" ? "Matches what you like" : o.detail]));
  const cats = (prefs ?? []).filter((p) => p.kind === "category").map((p) => p.value);
  const near = nearby.filter((l) => l.seller_user_id !== userId && (!cats.length || cats.includes(l.category))).slice(0, 12);
  return (
    <div className="space-y-12">
      {oppListings.length > 0 && (
        <section>
          <h2 className="wide mb-1 text-[20px] font-semibold">Picked by your agent</h2>
          <p className="mb-5 text-[14px] text-muted">Priced below what similar items sold for, or matching what you told it you like.</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{oppListings.filter((l) => l.seller_user_id !== userId).map((l) => <ListingCard key={l.id} l={l} note={notes.get(l.id)} />)}</div>
        </section>
      )}
      <section>
        <h2 className="wide mb-5 text-[20px] font-semibold">{cats.length ? "In the categories you follow" : "Fresh listings"}</h2>
        {near.length ? <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{near.map((l) => <ListingCard key={l.id} l={l} />)}</div>
          : <EmptyState title="Nothing new here yet" body="Start a buying mission and your agent will publish your demand so sellers come to you." />}
      </section>
    </div>
  );
}

async function Products({ userId, sp, lat, lng }: { userId: string; sp: Record<string, string | undefined>; lat?: number | null; lng?: number | null }) {
  const results = await searchListings({ q: sp.q, category: sp.category, maxCents: sp.max ? Number(sp.max) * 100 : null, maxMiles: sp.miles ? Number(sp.miles) : null, lat, lng, limit: 48 });
  if (!results.length) return <EmptyState title={sp.q ? `No listings for “${sp.q}” right now` : "No listings match these filters"} body="Your agent can wait for one. It publishes your demand and starts negotiating the moment a match is listed." action={<Link href={`/missions/new?title=${encodeURIComponent(sp.q ?? "")}`} className="inline-flex h-10 items-center rounded-[10px] bg-ink px-4 text-[14px] font-medium text-white">Create a buying mission</Link>} />;
  return <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{results.map((l) => <ListingCard key={l.id} l={l} note={l.seller_user_id === userId ? "Your listing" : undefined} />)}</div>;
}

async function Demand() {
  const demand = await demandSummary();
  if (!demand.length) return <EmptyState title="No open demand" body="When people's agents look for something that isn't listed, it shows up here." />;
  const max = Math.max(...demand.map((d) => d.agents));
  return (
    <div>
      <p className="mb-6 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">Agents looking for things that aren&apos;t listed yet. Counts are anonymous. If you own one, list it and these buyers are matched instantly.</p>
      <ul className="divide-y divide-line border-y border-line">
        {demand.map((d) => (
          <li key={d.product_key} className="grid grid-cols-[40px_1fr_auto] items-center gap-4 py-4 sm:grid-cols-[48px_1fr_200px_auto]">
            <div className="size-10 overflow-hidden rounded-[10px] sm:size-12"><ItemImage src={catalogImage(d.product_key)} title={d.label} /></div>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{d.label}</p>
              <p className="text-[12.5px] text-muted">{d.regions.slice(0, 3).join(", ") || "Anywhere"}{d.pickup_ok ? `, ${d.pickup_ok} open to pickup` : ""}</p>
            </div>
            <div className="hidden h-2 overflow-hidden rounded-full bg-surface sm:block"><div className="h-full rounded-full bg-bid" style={{ width: `${(d.agents / max) * 100}%` }} /></div>
            <div className="flex items-center gap-3">
              <span className="num text-[14px] font-semibold">{d.agents} agent{d.agents > 1 ? "s" : ""}</span>
              <Link href={`/inventory?sell=${encodeURIComponent(d.label)}`} className="rounded-[10px] border border-line-2 px-3 py-1.5 text-[13px] font-medium hover:border-ink">Sell one</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function Trades({ userId }: { userId: string }) {
  const { data } = await db().from("inventory_items").select("id, title, product_key, condition, estimated_value_cents, user_id").eq("visibility", "discoverable").is("archived_at", null).neq("user_id", userId).limit(40);
  const imgs = await imagesFor((data ?? []).map((d) => d.id));
  return (
    <div>
      <p className="mb-6 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">Items people own but haven&apos;t listed, open to the right offer or a trade. Start a trade mission and your agent looks for swaps, including three-way ones where everyone gets what they want.</p>
      {!data?.length ? <EmptyState title="No tradeable items nearby" body="Mark something in your inventory as open to offers and it shows up here for other agents." /> : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
          {data.map((i) => (
            <div key={i.id}>
              <div className="aspect-[4/3.4] overflow-hidden rounded-[14px] bg-surface">
                <ItemImage src={imgs.get(i.id) ?? catalogImage(i.product_key)} title={i.title} />
              </div>
              <p className="mt-3 text-[14px] font-medium">{i.title}</p>
              <p className="num text-[12.5px] text-muted">Worth about {usd(i.estimated_value_cents)}, open to offers</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
