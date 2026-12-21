import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { CONDITION_LABEL, type Condition } from "@/lib/catalog";
import { negotiationRows } from "@/lib/server/negotiations";
import { listingCardsByIds } from "@/lib/server/queries";
import { Chip } from "@/components/ui";
import { ActivityFeed } from "@/components/app/activity";
import { NegotiationRow } from "@/components/app/negotiation-row";
import { ListingCard } from "@/components/app/listing-card";
import { MissionControls } from "@/components/app/mission-controls";
import { ApprovalCard, type Approval } from "@/components/app/approval-card";
import { MISSION_KIND, MISSION_STATUS } from "@/components/app/mission-status";

export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: m } = await db().from("missions").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!m) notFound();
  const [{ data: children }, { data: intent }, { data: events }, { data: approvals }, { data: txs }] = await Promise.all([
    db().from("missions").select("id, kind, title, status, status_reason").eq("parent_mission_id", m.id).order("created_at"),
    db().from("buying_intents").select("id, min_condition, delivery, radius_miles, required_specs").eq("mission_id", m.id).maybeSingle(),
    db().from("agent_events").select("id, type, title, detail, tone, refs, created_at").eq("user_id", user.id).eq("refs->>mission_id", m.id).order("created_at", { ascending: false }).limit(30),
    db().from("approvals").select("id, kind, title, summary, payload, transaction_id, negotiation_id, expires_at, created_at").eq("user_id", user.id).eq("mission_id", m.id).eq("status", "pending"),
    db().from("transactions").select("id, item_title, status, total_cents, seller_net_cents, buyer_user_id").or(`buyer_mission_id.eq.${m.id},seller_mission_id.eq.${m.id}`),
  ]);
  const { data: matches } = intent ? await db().from("matches").select("listing_id, score").eq("intent_id", intent.id).not("listing_id", "is", null).order("score", { ascending: false }).limit(8) : { data: [] };
  const allNegs = await negotiationRows(user.id, { limit: 100 });
  const { data: negIds } = await db().from("negotiations").select("id").or(`buyer_mission_id.eq.${m.id},seller_mission_id.eq.${m.id}`);
  const ids = new Set((negIds ?? []).map((n) => n.id));
  const negs = allNegs.filter((n) => ids.has(n.id));
  const candidates = await listingCardsByIds((matches ?? []).map((x) => x.listing_id as string));
  const status = approvals?.length ? "AWAITING_APPROVAL" : negs.some((n) => ["INITIATED", "ACTIVE", "OFFER_PENDING"].includes(n.status)) && ["ACTIVE", "SEARCHING"].includes(m.status) ? "NEGOTIATING" : m.status;
  const s = MISSION_STATUS[status] ?? { label: status, tone: "neutral" as const };
  const facts: [string, string][] = [];
  if (m.budget_cents) facts.push([m.kind === "upgrade" ? "Net spend limit" : m.kind === "trade" ? "Cash limit" : "Limit, all-in", usd(m.budget_cents)]);
  if (m.target_cents) facts.push(["Hoping for", usd(m.target_cents)]);
  if (m.min_proceeds_cents) facts.push(["Minimum proceeds", usd(m.min_proceeds_cents)]);
  if (intent) { facts.push(["Condition", `${CONDITION_LABEL[intent.min_condition as Condition]} or better`]); facts.push(["Delivery", intent.delivery === "either" ? `Shipped, or pickup within ${intent.radius_miles ?? 25} mi` : intent.delivery === "ship" ? "Shipped" : `Pickup within ${intent.radius_miles ?? 25} mi`]); }
  facts.push(["Style", m.strategy === "quick" ? "Close fast" : m.strategy === "patient" ? "Patient" : m.strategy === "max_price" ? "Hold for price" : "Balanced"]);
  if (m.expires_at) facts.push(["Until", new Date(m.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })]);
  const mp = (m.params ?? {}) as Record<string, unknown>;

  return (
    <div>
      <Link href="/missions" className="mb-6 inline-block text-[13.5px] font-medium text-muted hover:text-ink">Missions</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{MISSION_KIND[m.kind]}</p>
          <h1 className="display mt-1 text-[32px] sm:text-[42px]">{m.title}</h1>
          <div className="mt-3 flex items-center gap-2"><Chip tone={s.tone} live={s.live}>{s.label}</Chip>{m.status_reason && <span className="text-[13.5px] text-muted">{m.status_reason}</span>}</div>
        </div>
      </div>
      <dl className="num mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-[16px] border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
        {facts.map(([k, v]) => <div key={k} className="bg-paper px-4 py-3.5"><dt className="text-[12px] text-muted">{k}</dt><dd className="mt-0.5 text-[14.5px] font-semibold">{v}</dd></div>)}
      </dl>
      {(m.instruction || mp.instructions) && <p className="mt-4 rounded-[12px] bg-surface px-4 py-3 text-[14px] text-ink-2">“{String(m.instruction ?? "")}{Array.isArray(mp.instructions) ? ` ${(mp.instructions as string[]).join(" ")}` : ""}”</p>}

      {!!approvals?.length && <section className="mt-10 grid gap-3">{(approvals as Approval[]).map((a) => <ApprovalCard key={a.id} a={a} />)}</section>}

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-12">
          {!!children?.length && (
            <section><h2 className="wide mb-3 text-[19px] font-semibold">Steps</h2>
              <ol className="space-y-2">{children.map((c, i) => { const cs = MISSION_STATUS[c.status] ?? { label: c.status, tone: "neutral" as const }; return (
                <li key={c.id}><Link href={`/missions/${c.id}`} className="flex items-center gap-4 rounded-[14px] border border-line px-4 py-3.5 hover:border-ink"><span className="num grid size-7 place-items-center rounded-full bg-surface text-[13px] font-semibold">{i + 1}</span><span className="flex-1"><span className="block text-[14.5px] font-medium">{c.title}</span>{c.status_reason && <span className="text-[12.5px] text-muted">{c.status_reason}</span>}</span><Chip tone={cs.tone} live={cs.live}>{cs.label}</Chip></Link></li>); })}</ol></section>
          )}
          <section><h2 className="wide mb-3 text-[19px] font-semibold">Negotiations</h2>
            {negs.length ? <div className="-mx-3 divide-y divide-line">{negs.map((n) => <NegotiationRow key={n.id} n={n} />)}</div> : <p className="text-[14px] text-muted">{["COMPLETED", "CANCELED", "EXPIRED"].includes(m.status) ? "None." : "None yet. Your agent starts one as soon as it finds a good match."}</p>}
          </section>
          {!!txs?.length && (
            <section><h2 className="wide mb-3 text-[19px] font-semibold">Deals</h2>
              <ul className="divide-y divide-line border-y border-line">{txs.map((t) => <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex justify-between gap-4 py-3 text-[14.5px] hover:underline"><span>{t.item_title}</span><span className="num font-medium">{t.buyer_user_id === user.id ? usd(t.total_cents) : `+${usd(t.seller_net_cents)}`}</span></Link></li>)}</ul></section>
          )}
          {candidates.length > 0 && m.kind === "buy" && (
            <section><h2 className="wide mb-1 text-[19px] font-semibold">Matches found</h2><p className="mb-4 text-[13.5px] text-muted">Listings that fit your mission, best fit first.</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">{candidates.map((l) => <ListingCard key={l.id} l={l} />)}</div></section>
          )}
        </div>
        <aside className="space-y-10">
          <section><h2 className="wide mb-3 text-[19px] font-semibold">Steer it</h2><MissionControls id={m.id} status={m.status} /></section>
          <section><h2 className="wide mb-2 text-[19px] font-semibold">Log</h2><ActivityFeed events={(events ?? []) as never} /></section>
        </aside>
      </div>
    </div>
  );
}
