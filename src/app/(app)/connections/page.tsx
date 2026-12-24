import Link from "next/link";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { ebaySellingEnabled } from "@/lib/marketplaces/ebay";
import { H2, PageHeader } from "@/components/ui";
import { ConnectionList } from "@/components/app/connections";
import { MARKETPLACE, type MarketplaceId } from "@/lib/marketplaces/catalog";
import { MarketplaceTile } from "@/components/app/marketplace-tile";
import { usd } from "@/lib/money";

export const metadata = { title: "Marketplaces" };
const RESULT: Record<string, { text: string; bad?: boolean }> = {
  connected: { text: "eBay is connected. Open one of your listings to post it there." },
  declined: { text: "eBay wasn't connected. Nothing changed." },
  failed: { text: "eBay didn't finish connecting. Try again.", bad: true },
  off: { text: "Connecting eBay isn't switched on yet. You can still post there with our help.", bad: true },
};

export default async function Connections({ searchParams }: { searchParams: Promise<{ ebay?: string }> }) {
  const user = await requirePageUser();
  const [{ data: conns }, { data: posts }, sp] = await Promise.all([
    db().from("marketplace_connections").select("marketplace, status, account_name").eq("user_id", user.id),
    db().from("external_postings").select("id, marketplace, status, price_cents, listing_id, listings(title)").eq("user_id", user.id).in("status", ["live", "take_down", "paused"]).order("status", { ascending: false }).order("posted_at", { ascending: false }).limit(50),
    searchParams,
  ]);
  const note = RESULT[sp.ebay ?? ""];
  return (
    <>
      <PageHeader title="Marketplaces" description="Sell the same item in more places and let your agent handle the offers there too. When it sells in one, Amidly gets it off the others, or tells you to." />
      {note && <p role="status" className={`mb-8 rounded-[12px] px-4 py-3 text-[14.5px] font-semibold ${note.bad ? "bg-bad-soft text-bad" : "bg-good-soft text-good"}`}>{note.text}</p>}
      <ConnectionList conns={(conns ?? []) as never} ebayReady={ebaySellingEnabled()} />
      <section className="mt-12">
        <H2>Posted elsewhere</H2>
        {!posts?.length ? <p className="text-[14.5px] text-ink-2">Nothing yet. Open one of <Link href="/listings" className="font-bold text-ink underline underline-offset-2">your listings</Link> and choose where else to sell it.</p> : (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-panel)] border border-line bg-paper">
            {posts.map((p) => (
              <li key={p.id}><Link href={`/marketplace/${p.listing_id}#elsewhere`} className="group flex items-center gap-4 px-4 py-3 hover:bg-surface sm:px-5">
                <MarketplaceTile id={p.marketplace as MarketplaceId} className="size-9 text-[13px]" />
                <span className="min-w-0 flex-1"><span className="thicken block truncate text-[15px] font-bold">{(p.listings as unknown as { title: string } | null)?.title}</span><span className="block text-[13.5px] text-ink-2">{MARKETPLACE[p.marketplace as MarketplaceId].name}</span>
                {p.status === "take_down" && <span className="block text-[13.5px] font-bold text-ask">Needs taking down</span>}
                {p.status === "paused" && <span className="block text-[13.5px] font-semibold text-ink-2">Down during a deal</span>}</span>
                <span className="num text-[15px] font-bold">{usd(p.price_cents)}</span>
              </Link></li>))}
          </ul>)}
      </section>
    </>
  );
}
