import Link from "next/link";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { imagesFor } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { Chip, EmptyState, PageHeader, TabLinks } from "@/components/ui";
import { TX_STATUS } from "@/components/app/tx-status";

export const metadata = { title: "Transactions" };

export default async function Transactions({ searchParams }: { searchParams: Promise<{ side?: string }> }) {
  const user = await requirePageUser();
  const side = (await searchParams).side;
  let q = db().from("transactions").select("id, reference, item_title, status, total_cents, seller_net_cents, price_cents, buyer_user_id, delivery_method, created_at, is_seeded, listings(item_id, product_key)").order("created_at", { ascending: false }).limit(200);
  q = side === "bought" ? q.eq("buyer_user_id", user.id) : side === "sold" ? q.eq("seller_user_id", user.id) : q.or(`buyer_user_id.eq.${user.id},seller_user_id.eq.${user.id}`);
  const { data } = await q;
  const rows = (data ?? []) as unknown as { id: string; reference: string; item_title: string; status: string; total_cents: number; seller_net_cents: number; price_cents: number; buyer_user_id: string; delivery_method: string; created_at: string; is_seeded: boolean; listings: { item_id: string; product_key: string | null } }[];
  const imgs = await imagesFor(rows.map((r) => r.listings.item_id));
  return (
    <>
      <PageHeader title="Transactions" description="Receipts, deliveries and payouts for every deal your agent closed." />
      <TabLinks tabs={[{ href: "/transactions", label: "All" }, { href: "/transactions?side=bought", label: "Bought" }, { href: "/transactions?side=sold", label: "Sold" }]} active={side ? `/transactions?side=${side}` : "/transactions"} />
      {!rows.length ? <EmptyState title="No transactions yet" body="When your agent closes a deal, the receipt, tracking and payout show up here." /> : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((t) => {
            const bought = t.buyer_user_id === user.id;
            const s = TX_STATUS[t.status] ?? { label: t.status, tone: "neutral" as const };
            const img = imgs.get(t.listings.item_id) ?? catalogImage(t.listings.product_key);
            return (
              <li key={t.id}>
                <Link href={`/transactions/${t.id}`} className="-mx-3 grid grid-cols-[44px_1fr_auto] items-center gap-4 rounded-[12px] px-3 py-3.5 hover:bg-surface sm:grid-cols-[44px_1fr_170px_110px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {img ? <img src={img} alt="" className="size-11 rounded-[10px] object-cover" /> : <div className="size-11 rounded-[10px] bg-surface" />}
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-semibold">{t.item_title}</p>
                    <p className="num text-[12.5px] text-muted">{bought ? "Bought" : "Sold"}, {new Date(t.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, {t.reference}</p>
                  </div>
                  <div className="hidden sm:block"><Chip tone={s.tone} live={s.live}>{s.label}</Chip></div>
                  <p className={`num text-right text-[15px] font-semibold ${bought ? "" : "text-good"}`}>{bought ? `−${usd(t.total_cents)}` : `+${usd(t.seller_net_cents)}`}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
