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
        <ul className="snap space-y-1">
          {rows.map((t) => {
            const bought = t.buyer_user_id === user.id;
            const s = TX_STATUS[t.status] ?? { label: t.status, tone: "neutral" as const };
            const img = imgs.get(t.listings.item_id) ?? catalogImage(t.listings.product_key);
            return (
              <li key={t.id}>
                <Link href={`/transactions/${t.id}`} className="group -mx-3 grid grid-cols-[60px_1fr_auto] items-center gap-4 rounded-[20px] px-3 py-3.5 hover:bg-surface sm:grid-cols-[60px_1fr_190px_130px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {img ? <img src={img} alt="" className="size-[60px] rounded-[14px] object-cover transition-[border-radius] duration-500 group-hover:rounded-[26px_6px_26px_6px]" /> : <div className="size-[60px] rounded-[14px] bg-line" />}
                  <div className="min-w-0">
                    <p className="thicken truncate text-[16px] font-bold">{t.item_title}</p>
                    <p className="num text-[13px] text-ink-2">{bought ? "Bought" : "Sold"}, {new Date(t.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, {t.reference}</p>
                  </div>
                  <div className="hidden sm:block"><Chip tone={s.tone} live={s.live}>{s.label}</Chip></div>
                  <p className={`num wide text-right text-[18px] font-bold ${bought ? "" : "text-good"}`}>{bought ? `−${usd(t.total_cents)}` : `+${usd(t.seller_net_cents)}`}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
