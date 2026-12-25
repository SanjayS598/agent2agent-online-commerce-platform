import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";
import { nameList } from "@/lib/domain/external";
import { MARKETPLACES } from "@/lib/marketplaces/catalog";
import { searchableMarkets, SOURCE_NAME, type OutsideOffer } from "@/lib/marketplaces/search";
import type { OutsidePicks } from "@/lib/recs/outside";
import { MarketplaceTile } from "./marketplace-tile";
import { PasteListing } from "./paste-listing";
import { OutsideGrid, type OutsideView } from "./outside-card";

export const outsideView = (o: OutsideOffer, ref: OutsideView["ref"], extra: Partial<OutsideView> = {}): OutsideView => ({ ref, id: o.externalId, market: o.source, site: SOURCE_NAME[o.source] ?? o.source, title: o.title, priceCents: o.priceCents, shippingCents: o.shippingCents, condition: o.condition, takesOffers: o.takesOffers, image: o.image, url: o.url, ...extra });
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const picksView = (p: OutsidePicks) => p.picks.map((x) => outsideView(x.offer, { key: x.key, externalId: x.offer.externalId }, { reason: `${x.reason}: ${x.want}`, maxCents: x.maxCents }));

/** What the agent found elsewhere because nothing real on Amidly fits. Says so, and says where it looked. */
export function FoundElsewhere({ p, cols }: { p: OutsidePicks; cols?: string }) {
  if (!p.missing.length || !p.checked.length) return null;
  const names = nameList(p.checked), found = p.picks.length > 0;
  return (
    <section>
      <h2 className="wide text-[22px] font-bold leading-tight">{found ? `Your agent looked on ${names}` : `Nothing yet, here or on ${names}`}</h2>
      <p className="mb-5 mt-1.5 max-w-[68ch] text-[15px] text-ink-2">{found ? `Nobody on Amidly is selling ${list(p.missing.slice(0, 3))} right now, so your agent searched further, and can haggle for the ones that take offers.` : `Your agent checked for ${list(p.missing.slice(0, 3))} and keeps checking. Start a mission and your agent tells you the moment one turns up.`}</p>
      {found && <OutsideGrid items={picksView(p)} cols={cols} />}
    </section>
  );
}

/** Sites with no search for apps. The links open with the search already filled in. */
export function SearchYourself({ title, budgetCents }: { title: string; budgetCents: number | null }) {
  const searched = new Set<string>(searchableMarkets().map((m) => m.id));
  return (
    <section>
      <h2 className="wide text-[20px] font-bold leading-tight">More places to look</h2>
      <p className="mb-4 mt-1 text-[14.5px] text-ink-2">Your agent can&apos;t search these itself. Each one opens with your search filled in.</p>
      <ul className="flex flex-wrap gap-2">{MARKETPLACES.flatMap((x) => x.search && !searched.has(x.id) ? [<li key={x.id}><a href={x.search(title, budgetCents ? budgetCents / 100 : null)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2.5 rounded-[12px] border-2 border-line-2 pl-2 pr-4 text-[14px] font-bold hover:border-ink"><MarketplaceTile id={x.id} className="size-7" />{x.name}</a></li>] : [])}</ul>
      <Haggle title={title} maxCents={budgetCents} />
    </section>
  );
}

/** Nothing here fits, so ask where to look next. Sites with an app search answer on this page; the rest open filled in. */
export function LookFurther({ title, body, q, maxCents, near, searchHref, markets, action }: { title: string; body: React.ReactNode; q: string; maxCents: number | null; near: string | null; /** Runs the search on this page. Null once it has run. */ searchHref: string | null; markets: string[]; action: React.ReactNode }) {
  const here = new Set<string>(searchableMarkets().map((m) => m.id)), dollars = maxCents ? maxCents / 100 : null;
  const row = "group flex h-full min-h-[76px] items-center gap-3.5 rounded-[16px] px-4 py-3 transition-[background,color,border-radius] duration-300";
  return (
    <section>
      <h2 className="wide max-w-[24ch] text-[28px] font-bold leading-[1.08] sm:text-[34px]">{title}</h2>
      <div className="mb-6 mt-2.5 max-w-[62ch] text-[16px] text-ink-2">{body}</div>
      <ul className="snap grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {searchHref && markets.length > 0 && <li><Link href={searchHref} scroll={false} className={`${row} bg-ink text-white hover:rounded-[30px_10px_30px_10px]`}><span className="grid size-11 shrink-0 place-items-center rounded-[24%] bg-white text-ink"><Search className="lean size-5" strokeWidth={2.8} /></span><span><span className="block text-[16px] font-bold">Search {nameList(markets)}</span><span className="block text-[13.5px] text-white/75">Your agent looks and shows you here</span></span></Link></li>}
        {MARKETPLACES.flatMap((x) => x.search && !here.has(x.id) ? [
          <li key={x.id}><a href={x.search(q, dollars)} target="_blank" rel="noopener noreferrer" className={`${row} bg-surface hover:rounded-[30px_10px_30px_10px] hover:bg-line`}><MarketplaceTile id={x.id} className="size-11" /><span className="min-w-0 flex-1"><span className="block text-[16px] font-bold">Search {x.name}</span><span className="block text-[13.5px] text-ink-2">Opens with your search filled in</span></span><ArrowUpRight aria-label="Opens in a new tab" className="size-5 shrink-0 text-ink-2 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink" strokeWidth={2.4} /></a></li>] : [])}
      </ul>
      <p className="mt-3.5 max-w-[68ch] text-[14px] text-ink-2">You can search eBay without an account. Facebook Marketplace and some others may ask you to sign in first.</p>
      {near && <p className="mt-1.5 text-[14px] text-ink-2">Local sites like Facebook Marketplace use the location you set there, so check that it says {near}.</p>}
      <Haggle title={q} maxCents={maxCents} />
      <div className="mt-7">{action}</div>
    </section>
  );
}

function Haggle({ title, maxCents }: { title: string; maxCents: number | null }) {
  return <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[16px] border-2 border-ink px-5 py-4"><p className="min-w-0 flex-1 basis-[240px] text-[15px] text-ink-2"><b className="block text-[16.5px] text-ink">Found one you like?</b>Paste the link. Your agent haggles, then tells you the best price they&apos;d take.</p><PasteListing title={title} maxCents={maxCents} variant="bid">Have my agent haggle</PasteListing></div>;
}
