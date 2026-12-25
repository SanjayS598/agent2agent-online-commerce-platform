import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { imagesFor } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { feeFor } from "@/lib/domain/plans";
import { sellerNet } from "@/lib/domain/fees";
import { Button, Chip, EmptyState, PageHeader, TabLinks, type Tone } from "@/components/ui";
import { ItemImage } from "@/components/app/item-image";

export const metadata = { title: "My listings" };
const STATUS: Record<string, { label: string; tone: Tone; live?: boolean }> = { active: { label: "For sale", tone: "bid", live: true }, reserved: { label: "In a deal", tone: "ask", live: true }, draft: { label: "Draft", tone: "neutral" }, sold: { label: "Sold", tone: "good" }, withdrawn: { label: "Taken down", tone: "neutral" }, removed: { label: "Removed", tone: "bad" } };
const STYLE: Record<string, string> = { quick: "Quick sale", max_price: "Maximize value", balanced: "Balanced", deadline: "Deadline sale", fixed: "Fixed price", auto_reduce: "Price steps down" };
const TABS = [["live", "For sale"], ["draft", "Drafts"], ["sold", "Sold"], ["off", "Taken down"]] as const;
const IN: Record<string, string[]> = { live: ["active", "reserved"], draft: ["draft"], sold: ["sold"], off: ["withdrawn", "removed"] };

export default async function MyListings({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requirePageUser();
  const asked = (await searchParams).show;
  const show = TABS.find(([k]) => k === asked)?.[0] ?? "live";
  const [{ data: all }, fee, pickupFee] = await Promise.all([
    db().from("listings").select("id, item_id, product_key, title, price_cents, ships, status, strategy, view_count, deadline_at, published_at, listing_private(min_net_cents, auto_sell, publish_after_mission)").eq("seller_user_id", user.id).order("created_at", { ascending: false }).limit(200),
    feeFor(user.id), feeFor(user.id, { pickup: true }),
  ]);
  const rows = (all ?? []).filter((l) => IN[show].includes(l.status));
  const [imgs, { data: negs }] = await Promise.all([
    imagesFor(rows.map((l) => l.item_id)),
    rows.length ? db().from("negotiations").select("listing_id, last_buyer_cents").in("listing_id", rows.map((l) => l.id)).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]) : { data: [] },
  ]);
  const talks = new Map<string, { n: number; best: number }>();
  for (const n of negs ?? []) { const t = talks.get(n.listing_id) ?? { n: 0, best: 0 }; talks.set(n.listing_id, { n: t.n + 1, best: Math.max(t.best, n.last_buyer_cents ?? 0) }); }
  const count = (k: string) => (all ?? []).filter((l) => IN[k].includes(l.status)).length;
  return (
    <>
      <PageHeader title="My listings" description="What you're selling, and who your agent is talking to about it." actions={<><Button variant="secondary" href="/listings/import">Import listings</Button><Button variant="secondary" href="/missions/new?kind=liquidate">Sell several at once</Button><Button href="/listings/new"><Plus className="size-4" strokeWidth={3} />New listing</Button></>} />
      <TabLinks tabs={TABS.map(([k, label]) => ({ href: k === "live" ? "/listings" : `/listings?show=${k}`, label, count: count(k) }))} active={show === "live" ? "/listings" : `/listings?show=${show}`} />
      {!rows.length ? <EmptyState title={show === "live" ? "Nothing for sale" : "Nothing here"} body="Write one listing and your agent takes it from there: questions, offers, payment and the shipping label." action={<div className="flex flex-wrap gap-2"><Button href="/listings/new">Sell something</Button><Button variant="secondary" href="/listings/import">Import from another site</Button></div>} /> : (
        <ul className="snap space-y-1">
          {rows.map((l) => {
            const lp = (Array.isArray(l.listing_private) ? l.listing_private[0] : l.listing_private) as { min_net_cents: number | null; auto_sell: boolean; publish_after_mission: string | null } | null;
            const s = STATUS[l.status] ?? { label: l.status, tone: "neutral" as const }, t = talks.get(l.id);
            return (
              <li key={l.id}><Link href={`/marketplace/${l.id}`} className="group -mx-3 grid grid-cols-[72px_1fr] items-center gap-x-5 gap-y-2 rounded-[14px] p-3 hover:bg-surface sm:grid-cols-[92px_minmax(0,1fr)_170px_150px]">
                <div className="aspect-square overflow-hidden rounded-[16px] bg-surface transition-[border-radius] duration-500 group-hover:rounded-[30px_6px_30px_6px]"><ItemImage src={imgs.get(l.item_id) ?? catalogImage(l.product_key)} title={l.title} /></div>
                <div className="min-w-0"><p className="thicken truncate text-[17px] font-bold">{l.title}</p><div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2"><Chip tone={s.tone} live={s.live}>{lp?.publish_after_mission && l.status === "draft" ? "Waiting for your upgrade" : s.label}</Chip><span>{STYLE[l.strategy] ?? "Balanced"}{lp?.auto_sell ? ", sells without asking" : ""}</span></div></div>
                <div className="num col-start-2 text-[14px] sm:col-start-3">{t ? <><p className="font-bold text-bid">{t.n} buyer{t.n > 1 ? "s" : ""} talking</p><p className="text-ink-2">{t.best ? `Best offer ${usd(t.best)}` : "No offer yet"}</p></> : <p className="text-ink-2">{l.view_count ?? 0} view{l.view_count === 1 ? "" : "s"}</p>}</div>
                <div className="num col-start-2 sm:col-start-4 sm:text-right"><p className="wide text-[22px] font-bold leading-none">{usd(l.price_cents)}</p><p className="mt-1.5 text-[13px] text-ink-2">You receive {usd(sellerNet(l.price_cents, l.ships ? fee : pickupFee))}</p></div>
              </Link></li>);
          })}
        </ul>
      )}
    </>
  );
}
