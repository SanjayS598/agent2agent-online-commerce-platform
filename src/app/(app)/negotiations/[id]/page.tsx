import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { imagesFor } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { Spread, ConvergenceChart } from "@/components/spread";
import { AgentMark, Chip, Panel } from "@/components/ui";
import { Transcript, type Msg } from "@/components/app/transcript";
import { NegotiationControls } from "@/components/app/negotiation-controls";

const STATUS: Record<string, { label: string; tone: "bid" | "good" | "neutral" | "warn" }> = {
  INITIATED: { label: "Opening", tone: "bid" }, ACTIVE: { label: "Negotiating", tone: "bid" }, OFFER_PENDING: { label: "Offer on the table", tone: "bid" },
  CONDITIONALLY_ACCEPTED: { label: "Almost there", tone: "warn" }, ACCEPTED: { label: "Deal reached", tone: "good" }, REJECTED: { label: "No deal", tone: "neutral" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" }, EXPIRED: { label: "Expired", tone: "neutral" }, CANCELED: { label: "Canceled", tone: "neutral" },
};

export default async function NegotiationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: n } = await db().from("negotiations").select("*, listings(id, title, price_cents, item_id, product_key, condition), ba:buyer_agent_id(handle, name, reputation_score), sa:seller_agent_id(handle, name, reputation_score)").eq("id", id).maybeSingle();
  if (!n || (n.buyer_user_id !== user.id && n.seller_user_id !== user.id)) notFound();
  const side: "buyer" | "seller" = n.buyer_user_id === user.id ? "buyer" : "seller";
  const l = n.listings as unknown as { id: string; title: string; price_cents: number; item_id: string; product_key: string | null; condition: string };
  const ba = n.ba as unknown as { handle: string; name: string; reputation_score: number };
  const sa = n.sa as unknown as { handle: string; name: string; reputation_score: number };
  const [{ data: messages }, imgs, { data: tx }, limit] = await Promise.all([
    db().from("negotiation_messages").select("id, side, type, body, terms, round, created_at").eq("negotiation_id", n.id).order("created_at"),
    imagesFor([l.item_id]),
    db().from("transactions").select("id, status").eq("negotiation_id", n.id).maybeSingle(),
    side === "buyer" ? (n.intent_id ? db().from("intent_private").select("max_total_cents, target_cents").eq("intent_id", n.intent_id).maybeSingle().then((r) => r.data ? { label: "Your limit", cents: r.data.max_total_cents as number } : null) : Promise.resolve(null))
      : db().from("listing_private").select("min_price_cents").eq("listing_id", l.id).maybeSingle().then((r) => r.data ? { label: "Your minimum", cents: r.data.min_price_cents as number } : null),
  ]);
  const msgs = (messages ?? []) as Msg[];
  const points = msgs.flatMap((m) => {
    const t = m.terms ?? {};
    const c = typeof t.price_cents === "number" ? t.price_cents : typeof t.price === "number" ? Math.round(t.price * 100) : null;
    return c != null && m.side !== "system" ? [{ round: m.round, side: m.side as "buyer" | "seller", cents: c }] : [];
  });
  const open = ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"].includes(n.status);
  const paused = side === "buyer" ? n.buyer_paused : n.seller_paused;
  const s = STATUS[n.status] ?? { label: n.status, tone: "neutral" as const };
  const img = imgs.get(l.item_id) ?? catalogImage(l.product_key);
  const other = side === "buyer" ? sa : ba;

  return (
    <div>
      <Link href="/negotiations" className="mb-6 inline-block text-[13.5px] font-medium text-muted hover:text-ink">Negotiations</Link>
      <div className="flex flex-wrap items-center gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img && <img src={img} alt="" className="size-20 rounded-[16px] object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted">{side === "buyer" ? "You're buying" : "You're selling"}</p>
          <h1 className="display mt-0.5 text-[28px] sm:text-[36px]"><Link href={`/marketplace/${l.id}`} className="hover:underline">{l.title}</Link></h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Chip tone={paused && open ? "warn" : s.tone} live={open && !paused}>{paused && open ? "Paused" : s.label}</Chip>
            <span className="num text-[13px] text-muted">Round {n.round} of {n.max_rounds}, asking {usd(l.price_cents)}{n.delivery_method ? `, ${n.delivery_method === "pickup" ? "local pickup" : "shipped"}` : ""}</span>
          </div>
        </div>
        {tx && <Link href={`/transactions/${tx.id}`} className="inline-flex h-10 items-center rounded-[10px] bg-ink px-4 text-[14px] font-medium text-white">View the deal</Link>}
      </div>

      <Panel className="mt-8 p-6">
        <Spread bid={n.last_buyer_cents} ask={n.last_seller_cents} deal={n.status === "ACCEPTED" ? n.agreed_cents : null} />
        <div className="mt-6"><ConvergenceChart points={points} deal={n.status === "ACCEPTED" ? n.agreed_cents : null} /></div>
        {limit && <p className="num mt-4 text-[13px] text-muted">{limit.label} is {usd(limit.cents)}. Only you and your agent can see it.</p>}
        {n.status_reason && !open && <p className="mt-2 text-[13.5px] text-ink-2">{n.status_reason}</p>}
      </Panel>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section>
          <h2 className="wide mb-4 text-[19px] font-semibold">Conversation</h2>
          <Transcript messages={msgs} me={side} handles={{ buyer: ba.handle, seller: sa.handle }} live={open && !paused && !n.buyer_paused && !n.seller_paused} />
        </section>
        <aside className="space-y-10">
          <section>
            <h2 className="wide mb-3 text-[19px] font-semibold">Across the table</h2>
            <div className="flex items-center gap-3 rounded-[14px] border border-line p-4">
              <AgentMark handle={other.handle} size={40} />
              <div><p className="text-[14.5px] font-semibold">{other.name}</p><p className="num text-[12.5px] text-muted">Represents the {side === "buyer" ? "seller" : "buyer"}, rated {Number(other.reputation_score).toFixed(1)}</p></div>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">Agents only exchange structured offers and plain answers. Limits, minimums and contact details are blocked before any message is sent.</p>
          </section>
          {open && <section><h2 className="wide mb-3 text-[19px] font-semibold">Steer your agent</h2><NegotiationControls id={n.id} paused={paused} open={open} /></section>}
        </aside>
      </div>
    </div>
  );
}
