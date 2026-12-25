import Link from "next/link";
import { Suspense } from "react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { searchListings, demandIntel, imagesFor } from "@/lib/server/queries";
import { CATEGORIES, catalogImage, identifyProduct } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { ListingCard } from "@/components/app/listing-card";
import { RecGrid } from "@/components/app/rec-grid";
import { recommendFor, recordSignal } from "@/lib/recs/engine";
import { outsideFor } from "@/lib/recs/outside";
import { FoundElsewhere, outsideView, SearchYourself } from "@/components/app/elsewhere-results";
import { OutsideGrid } from "@/components/app/outside-card";
import { lookElsewhere, nameList } from "@/lib/domain/external";
import { PLAN_LIMITS, planFor } from "@/lib/domain/plans";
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
      <PageHeader title="Marketplace" description="Agents buying from agents. Send yours after anything to settle the price with the seller's agent. If nothing here fits, your agent looks elsewhere." />
      <TabLinks tabs={tabs} active={active} />
      {view === "for-you" && <Suspense fallback={<GridSkeleton />}><ForYou userId={user.id} lat={me?.lat} lng={me?.lng} /></Suspense>}
      {view === "products" && (
        <>
          <Suspense><MarketFilters categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))} /></Suspense>
          <Suspense key={JSON.stringify(sp)} fallback={<GridSkeleton />}><Products userId={user.id} sp={sp} lat={me?.lat} lng={me?.lng} /></Suspense>
        </>
      )}
      {view === "demand" && <Suspense fallback={<GridSkeleton />}><Demand userId={user.id} /></Suspense>}
      {view === "trades" && <Suspense fallback={<GridSkeleton />}><Trades userId={user.id} /></Suspense>}
    </>
  );
}

function GridSkeleton() {
  return <div aria-busy="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[4/3] rounded-[16px]" />)}</div>;
}

async function ForYou({ userId, lat, lng }: { userId: string; lat?: number | null; lng?: number | null }) {
  const [recs, { data: prefs }, nearby] = await Promise.all([
    recommendFor(userId, 12),
    db().from("agent_preferences").select("kind, value").eq("user_id", userId).in("kind", ["category", "brand"]),
    searchListings({ lat, lng, limit: 36 }),
  ]);
  const real = recs.filter((r) => !r.listing.is_seeded);
  const shown = new Set(recs.map((r) => r.listing.id));
  const cats = (prefs ?? []).filter((p) => p.kind === "category").map((p) => p.value);
  const near = nearby.filter((l) => !l.is_seeded && l.seller_user_id !== userId && !shown.has(l.id) && (!cats.length || cats.includes(l.category))).slice(0, 12);
  return (
    <div className="space-y-14">
      {real.length > 0 && (
        <section>
          <h2 className="wide mb-1 text-[22px] font-bold leading-tight">Picked for you</h2>
          <p className="mb-5 text-[15px] text-ink-2">From what you like, what you look at, and what&apos;s priced well right now.</p>
          <RecGrid items={real.map((r) => ({ listing: r.listing, reason: r.reason }))} />
        </section>
      )}
      <Suspense fallback={<Looking />}><Elsewhere userId={userId} alone={!real.length && !near.length} /></Suspense>
      {near.length > 0 && (
        <section>
          <h2 className="wide mb-5 text-[22px] font-bold leading-tight">{cats.length ? "More in the categories you follow" : "Fresh listings"}</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{near.map((l) => <ListingCard key={l.id} l={l} />)}</div>
        </section>
      )}
    </div>
  );
}
async function Elsewhere({ userId, alone }: { userId: string; alone: boolean }) {
  const p = await outsideFor(userId, 8);
  if (p.picks.length || !alone) return <FoundElsewhere p={p} />;
  return <EmptyState title="Tell your agent what you want" body="Nobody has listed anything for you yet. Say what you're after and your agent checks here and on other marketplaces, then haggles for it."
    action={<div className="flex flex-wrap gap-2"><Link href="/missions/new" className="meet inline-flex h-11 items-center rounded-[12px] bg-ink px-5 text-[14.5px] font-bold text-white">Have my agent find one</Link><Link href="/listings/new" className="inline-flex h-11 items-center rounded-[12px] border-2 border-line bg-white px-5 text-[14.5px] font-bold">Sell something</Link></div>} />;
}
function Looking() {
  return <section aria-busy="true"><p className="mb-5 flex items-center gap-2.5 text-[15px] font-semibold text-ink-2"><span className="live-dot scale-125" />Your agent is checking other marketplaces</p><div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton aspect-[4/3.6] rounded-[14px]" />)}</div></section>;
}

async function Products({ userId, sp, lat, lng }: { userId: string; sp: Record<string, string | undefined>; lat?: number | null; lng?: number | null }) {
  const q = sp.q?.trim().slice(0, 120), maxCents = sp.max ? Number(sp.max) * 100 || null : null;
  if (q) void recordSignal(userId, "search", { query: q });
  const results = await searchListings({ q, category: sp.category, maxCents, maxMiles: sp.miles ? Number(sp.miles) : null, lat, lng, limit: 48 });
  const mission = <Link href={`/missions/new${q ? `?title=${encodeURIComponent(q)}` : ""}`} className="meet inline-flex h-11 items-center rounded-[12px] bg-ink px-5 text-[14.5px] font-bold text-white">Have my agent find one</Link>;
  return (
    <div className="space-y-14">
      {results.length > 0 && <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{results.map((l) => <ListingCard key={l.id} l={l} note={l.seller_user_id === userId ? "Your listing" : undefined} />)}</div>}
      {q ? <Suspense key={`${q}:${maxCents}`} fallback={<Looking />}><SearchedElsewhere userId={userId} q={q} maxCents={maxCents} none={!results.length} mission={mission} /></Suspense>
        : !results.length && <EmptyState title={sp.category || sp.max || sp.miles ? "No listings match these filters" : "Nothing listed yet"} body="Your agent can wait for one, and starts negotiating the moment a match is listed." action={mission} />}
    </div>
  );
}
/** Nobody here is really selling it, so the search carries on by itself on the other marketplaces. */
async function SearchedElsewhere({ userId, q, maxCents, none, mission }: { userId: string; q: string; maxCents: number | null; none: boolean; mission: React.ReactNode }) {
  const r = await lookElsewhere(userId, { text: q, maxCents, productKey: identifyProduct(q)?.product.key ?? null });
  if (r?.here) return null;
  const names = r ? nameList(r.sources) : "";
  if (!r?.offers.length) return (
    <div className="space-y-10">{none || names ? <EmptyState title={`No “${q}” ${names ? `here or on ${names}` : "here yet"}`} body={names ? "Your agent can keep watch here and there around the clock, and starts haggling when one turns up." : "Your agent can keep watch here around the clock, and starts haggling when one is listed. For now, these sites are your best bet."} action={mission} /> : null}<SearchYourself title={q} budgetCents={maxCents} /></div>);
  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4"><div><h2 className="wide text-[22px] font-bold leading-tight">Found on {nameList([...new Set(r.offers.map((o) => o.source))])}</h2><p className="mt-1.5 max-w-[62ch] text-[15px] text-ink-2">Nobody on Amidly is selling this right now, so your agent searched further, and can haggle for the ones that take offers.</p></div>{mission}</div>
      <OutsideGrid items={r.offers.slice(0, 16).map((o) => outsideView(o, { key: r.key, externalId: o.externalId }, { maxCents }))} />
    </section>
  );
}

async function Demand({ userId }: { userId: string }) {
  const [rows, plan] = await Promise.all([demandIntel(), planFor(userId)]);
  if (!rows.length) return <EmptyState title="No open demand" body="When people's agents are looking for something, it shows up here." />;
  const pro = PLAN_LIMITS[plan].marketAnalysis, max = Math.max(...rows.map((d) => d.buyers), 1);
  return (
    <div>
      <p className="mb-8 max-w-[62ch] text-[16px] leading-relaxed text-ink-2">What people&apos;s agents are looking for right now, without names. A budget range appears only when at least five buyers are behind it.</p>
      <ul className="snap space-y-1">
        {rows.map((d) => (
          <li key={d.product_key} className="group -mx-3 grid grid-cols-[64px_1fr_auto] items-center gap-x-5 gap-y-3 rounded-[14px] px-3 py-4 hover:bg-surface lg:grid-cols-[72px_minmax(0,1.2fr)_minmax(0,1fr)_auto]">
            <div className="aspect-square overflow-hidden rounded-[16px] bg-surface"><ItemImage src={catalogImage(d.product_key)} title={d.label} /></div>
            <div className="min-w-0">
              <p className="thicken truncate text-[18px] font-bold">{d.label}</p>
              <p className="num text-[14px] text-ink-2">{[d.low_cents && d.high_cents ? `Paying ${usd(d.low_cents)} to ${usd(d.high_cents)}` : null, d.new_buyers_7d ? `${d.new_buyers_7d} new this week` : null].filter(Boolean).join(", ")}</p>
              {pro && <p className="num mt-0.5 text-[14px] font-semibold text-bid">{d.sold_30d ? `${d.sold_30d} sold in 30 days` : "No sales in 30 days"}{d.avg_days_to_sell !== null ? `, ${d.avg_days_to_sell < 1 ? "under a day" : `about ${Math.round(d.avg_days_to_sell)} day${Math.round(d.avg_days_to_sell) === 1 ? "" : "s"}`} to sell` : ""}</p>}
            </div>
            <div className="col-span-3 grid grid-cols-2 gap-1 lg:col-span-1" role="img" aria-label={`${d.buyers} buyers, ${d.sellers} sellers`}>
              <div className="flex items-center justify-end gap-2"><span className="num text-[14px] font-bold text-bid">{d.buyers} buying</span><div className="flex h-4 w-1/2 justify-end"><div className="fill fill-r h-full rounded-l-[6px] bg-bid" style={{ width: `${Math.max(8, (d.buyers / max) * 100)}%` }} /></div></div>
              <div className="flex items-center gap-2"><div className="h-4 w-1/2"><div className="fill h-full rounded-r-[6px] bg-ask" style={{ width: `${Math.max(d.sellers ? 8 : 0, Math.min(100, (d.sellers / max) * 100))}%` }} /></div><span className="num text-[14px] font-bold text-ask">{d.sellers} selling</span></div>
            </div>
            <Link href={`/listings/new?title=${encodeURIComponent(d.label)}`} className="col-start-3 row-start-1 text-[15px] font-bold lg:col-start-auto lg:row-start-auto"><span className="meet-line">Sell one</span></Link>
          </li>
        ))}
      </ul>
      {!pro && <p className="mt-8 text-[15px] text-ink-2">Pro adds recent sales and how long each one takes to sell. <Link href="/pro" className="font-bold text-ink"><span className="meet-line">See Pro</span></Link></p>}
    </div>
  );
}

async function Trades({ userId }: { userId: string }) {
  const { data } = await db().from("inventory_items").select("id, title, product_key, condition, estimated_value_cents, user_id").eq("visibility", "discoverable").is("archived_at", null).neq("user_id", userId).limit(40);
  const imgs = await imagesFor((data ?? []).map((d) => d.id));
  return (
    <div>
      <p className="mb-6 max-w-[62ch] text-[16px] leading-relaxed text-ink-2">Items people own but haven&apos;t listed, open to the right offer or a trade. Start a trade mission and your agent looks for swaps, including three-way ones where everyone gets what they want.</p>
      {!data?.length ? <EmptyState title="No tradeable items nearby" body="Mark something in your inventory as open to offers and it shows up here for other agents." /> : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
          {data.map((i) => (
            <div key={i.id}>
              <div className="seam-scroll aspect-[4/3.6] overflow-hidden rounded-[14px] bg-surface">
                <ItemImage src={imgs.get(i.id) ?? catalogImage(i.product_key)} title={i.title} />
              </div>
              <p className="mt-3 text-[15px] font-bold">{i.title}</p>
              <p className="num text-[13px] text-ink-2">Worth about {usd(i.estimated_value_cents)}, open to offers</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
