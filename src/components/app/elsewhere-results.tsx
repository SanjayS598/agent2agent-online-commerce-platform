import { nameList } from "@/lib/domain/external";
import { MARKETPLACES } from "@/lib/marketplaces/catalog";
import { searchableMarkets, SOURCE_NAME, type OutsideOffer } from "@/lib/marketplaces/search";
import type { OutsidePicks } from "@/lib/recs/outside";
import { MarketplaceTile } from "./marketplace-tile";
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
    </section>
  );
}
