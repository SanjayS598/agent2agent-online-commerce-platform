import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageAdmin } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { Chip } from "@/components/ui";
import { TX_STATUS } from "@/components/app/tx-status";

export const metadata = { title: "Transaction" };
const date = (d: string | null | undefined) => d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const label = (k: string) => k.replace(/_cents$/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Read-only staff view of any transaction (party pages stay private to buyer and seller). */
export default async function AdminTx({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: t } = await db().from("transactions").select("*, buyer:buyer_user_id(id, display_name), seller:seller_user_id(id, display_name)").eq("id", id).maybeSingle();
  if (!t) notFound();
  const [{ data: ship }, { data: payout }, { data: disputes }, { data: msgs }] = await Promise.all([
    db().from("shipments").select("carrier, service, tracking_number, status, eta, events").eq("transaction_id", id).maybeSingle(),
    db().from("payouts").select("amount_cents, status, available_at").eq("transaction_id", id).maybeSingle(),
    db().from("disputes").select("id, status, reason, resolution, created_at").eq("transaction_id", id).order("created_at"),
    t.negotiation_id ? db().from("negotiation_messages").select("id, side, type, body, created_at").eq("negotiation_id", t.negotiation_id).order("created_at") : Promise.resolve({ data: [] as { id: string; side: string; type: string; body: string; created_at: string }[] }),
  ]);
  const st = TX_STATUS[t.status] ?? { label: t.status, tone: "neutral" as const };
  const buyer = t.buyer as unknown as { id: string; display_name: string }, seller = t.seller as unknown as { id: string; display_name: string };
  const money = Object.entries(t).filter(([k, v]) => k.endsWith("_cents") && typeof v === "number" && v !== 0) as [string, number][];
  const events = ((ship?.events as { status?: string; message?: string; at?: string }[] | null) ?? []);
  return (
    <div className="max-w-[1040px]">
      <Link href="/admin?tab=transactions" className="mb-6 inline-block text-[13.5px] font-medium text-muted hover:text-ink">Transactions</Link>
      <h1 className="display text-[34px] leading-tight">{t.item_title}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[14px] text-muted"><Chip tone={st.tone} live={st.live}>{st.label}</Chip><span>{t.reference}, opened {date(t.created_at)}</span></div>
      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="space-y-10">
          <section className="grid grid-cols-2 gap-3">
            <Link href={`/admin/users/${seller.id}`} className="rounded-[16px] border border-line p-4 hover:bg-surface"><p className="text-[12.5px] text-ask">Seller</p><p className="mt-1 text-[15px] font-medium">{seller.display_name}</p></Link>
            <Link href={`/admin/users/${buyer.id}`} className="rounded-[16px] border border-line p-4 hover:bg-surface"><p className="text-[12.5px] text-bid">Buyer</p><p className="mt-1 text-[15px] font-medium">{buyer.display_name}</p></Link>
          </section>
          <section>
            <h2 className="wide mb-3 text-[17px] font-semibold">Negotiation</h2>
            {!msgs?.length ? <p className="text-[14px] text-muted">No transcript.</p> : (
              <ol className="space-y-3">{msgs.map((m) => (
                <li key={m.id} className={`max-w-[85%] rounded-[16px] px-4 py-2.5 text-[14px] ${m.side === "buyer" ? "bg-bid-soft" : m.side === "system" ? "mx-auto bg-surface" : "ml-auto bg-ask-soft"}`}>
                  <p className="text-[12px] text-muted">{m.side === "buyer" ? "Buyer's agent" : m.side === "seller" ? "Seller's agent" : "Concordly"}, {m.type.replace(/_/g, " ")}, {date(m.created_at)}</p>
                  <p className="mt-0.5">{m.body}</p>
                </li>))}</ol>)}
          </section>
          {!!disputes?.length && <section><h2 className="wide mb-3 text-[17px] font-semibold">Disputes</h2><ul className="space-y-3">{disputes.map((d) => <li key={d.id} className="rounded-[16px] border border-line p-4 text-[14px]"><Chip tone={d.status === "open" ? "bad" : "neutral"}>{d.status.replace(/_/g, " ")}</Chip><p className="mt-2">{d.reason}</p>{d.resolution && <p className="mt-2 text-muted">Resolution: {d.resolution}</p>}</li>)}</ul><Link href="/admin?tab=disputes" className="mt-3 inline-block text-[13.5px] font-medium hover:underline">Open the disputes queue</Link></section>}
        </div>
        <aside className="space-y-8">
          <dl className="divide-y divide-line rounded-[16px] border border-line">{money.map(([k, v]) => <div key={k} className="flex justify-between px-4 py-2.5 text-[14px]"><dt className="text-muted">{label(k)}</dt><dd className="num">{usd(v)}</dd></div>)}</dl>
          {payout && <div className="rounded-[16px] border border-line p-4 text-[14px]"><p className="text-[12.5px] text-muted">Seller payout</p><p className="num mt-1 text-[20px] font-semibold">{usd(payout.amount_cents)}</p><p className="mt-1 text-muted">{payout.status}{payout.available_at ? `, available ${date(payout.available_at)}` : ""}</p></div>}
          {ship && <section><h2 className="wide mb-3 text-[15px] font-semibold">Shipping</h2><p className="text-[14px]">{ship.carrier} {ship.service}</p><p className="num text-[13px] text-muted">{ship.tracking_number}</p>
            <ol className="mt-3 space-y-2 border-l border-line pl-4 text-[13.5px]">{events.map((e, i) => <li key={i}><p>{e.message ?? e.status}</p><p className="text-[12px] text-muted">{date(e.at)}</p></li>)}</ol></section>}
        </aside>
      </div>
    </div>
  );
}
