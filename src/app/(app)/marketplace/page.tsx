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
import { fits } from "@/lib/fit";
import { findPlace, pointOf } from "@/lib/places";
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
  const { data: me } = await db().from("profiles").select("lat, lng, city, region, postal_code").eq("id", user.id).single();
  const home = me ? pointOf(me) : null, place = typeof sp.near === "string" ? findPlace(sp.near) : null;
  const where: Where = place ? { lat: place.lat, lng: place.lng, near: place.label } : home ? { lat: home[0], lng: home[1], near: null } : null;
  return (
    <>
      <PageHeader title="Marketplace" description="Agents buying from agents. Send yours after anything to settle the price with the seller's agent. If nothing here fits, your agent can wait for one." />
      <TabLinks tabs={tabs} active={active} />
      {view === "for-you" && <Suspense fallback={<GridSkeleton />}><ForYou userId={user.id} lat={home?.[0]} lng={home?.[1]} /></Suspense>}
      {view === "products" && (
        <>
          <Suspense><MarketFilters key={sp.q ?? ""} near={place?.label ?? null} home={me?.city && me.region ? `${me.city}, ${me.region}` : null} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))} /></Suspense>
          {sp.near && !place && <p role="alert" className="mb-6 text-[15px] font-semibold text-bad">We don&apos;t know “{sp.near.slice(0, 80)}”, so distances are from home. Try a ZIP, or a city and state.</p>}
          <Suspense key={JSON.stringify(sp)} fallback={<GridSkeleton />}><Products userId={user.id} sp={sp} where={where} /></Suspense>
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
      {!real.length && !near.length && <EmptyState title="Tell your agent what you want" body="Nobody has listed anything for you yet. Say what you're after, and your agent starts haggling the moment one is listed."
        action={<div className="flex flex-wrap gap-2"><Link href="/missions/new" className="meet inline-flex h-11 items-center rounded-[12px] bg-ink px-5 text-[14.5px] font-bold text-white">Have my agent find one</Link><Link href="/listings/new" className="inline-flex h-11 items-center rounded-[12px] border-2 border-line bg-white px-5 text-[14.5px] font-bold">Sell something</Link></div>} />}
      {near.length > 0 && (
        <section>
          <h2 className="wide mb-5 text-[22px] font-bold leading-tight">{cats.length ? "More in the categories you follow" : "Fresh listings"}</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{near.map((l) => <ListingCard key={l.id} l={l} />)}</div>
        </section>
      )}
    </div>
  );
}
type Where = { lat: number; lng: number; /** Set when it isn't home. */ near: string | null } | null;
async function Products({ userId, sp, where }: { userId: string; sp: Record<string, string | undefined>; where: Where }) {
  const q = sp.q?.trim().slice(0, 120), maxCents = sp.max ? Number(sp.max) * 100 || null : null, miles = Math.min(500, Math.max(0, Math.round(Number(sp.miles)) || 0)) || null, near = where?.near ?? null;
  if (q) void recordSignal(userId, "search", { query: q });
  const base = { q, category: sp.category, maxCents, lat: where?.lat, lng: where?.lng, limit: 48 };
  const results = await searchListings({ ...base, maxMiles: miles });
  const product = q ? identifyProduct(q)?.product.key ?? null : null;
  // The search is forgiving, so what comes back isn't always the thing they asked for. Demo and own listings can't be bought.
  const real = (l: (typeof results)[number]) => !l.is_seeded && l.seller_user_id !== userId && (!q || fits(q, l.title) || (!!product && l.product_key === product));
  const matched = results.some(real), miss = !!q && !matched;
  const far = miss && miles ? (await searchListings(base)).filter((l) => real(l) && l.miles != null).sort((a, b) => a.miles! - b.miles!) : [];
  const href = (changes: Record<string, string | null>) => { const n = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, view: "products", ...changes })) if (typeof v === "string" && v) n.set(k, v); return `/marketplace?${n}`; };
  const spot = near ? { near, ...(miles ? { miles: String(miles) } : {}) } : null, from = spot ? new URLSearchParams(spot).toString() : undefined;
  const mission = <Link href={`/missions/new?${new URLSearchParams({ ...(q ? { title: q } : {}), ...spot })}`} className="meet inline-flex h-11 items-center rounded-[12px] bg-ink px-5 text-[14.5px] font-bold text-white">Have my agent find one</Link>;
  const grid = (rows: typeof results) => <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{rows.map((l) => <ListingCard key={l.id} l={l} from={from} note={l.seller_user_id === userId ? "Your listing" : undefined} />)}</div>;
  const around = near ? `within ${miles} miles of ${near}` : `within ${miles} miles of you`;
  const close = miles ? results.filter((l) => l.miles != null && l.miles <= miles) : results, shipped = miles ? results.filter((l) => !close.includes(l)) : [];
  const anyDistance = <Link href={href({ miles: null })} className="font-bold text-ink"><span className="meet-line">Show any distance</span></Link>;
  return (
    <div className="space-y-14">
      {miss && <EmptyState title={`Nobody has “${q}”${miles ? ` ${around}` : " right now"}`} action={mission}
        body={<>{far.length > 0 && <>{far.length === 1 ? "There's one" : `There are ${far.length}`} farther away, the closest {Math.round(far[0].miles!)} miles off. {anyDistance}. </>}Your agent can wait for one, and starts negotiating the moment a match is listed.</>} />}
      {miss && results.length > 0 && <section><h2 className="wide mb-5 text-[22px] font-bold leading-tight">Close to what you searched</h2>{grid(results)}</section>}
      {!miss && !miles && results.length > 0 && grid(results)}
      {!miss && miles && results.length > 0 && <>
        <section>
          <h2 className="wide mb-5 text-[22px] font-bold leading-tight">{close.length ? around[0].toUpperCase() + around.slice(1) : `Nothing ${around}`}</h2>
          {close.length ? grid(q ? close : [...close].sort((a, b) => a.miles! - b.miles!)) : <p className="text-[15px] text-ink-2">These can be shipped to you instead. {anyDistance}</p>}
        </section>
        {shipped.length > 0 && <section><h2 className="wide mb-5 text-[22px] font-bold leading-tight">Farther away, but ships to you</h2>{grid(shipped)}</section>}
      </>}
      {!q && !results.length && <EmptyState title={miles ? `Nothing ${around}` : sp.category || sp.max ? "No listings match these filters" : "Nothing listed yet"} body="Your agent can wait for one, and starts negotiating the moment a match is listed." action={mission} />}
    </div>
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
