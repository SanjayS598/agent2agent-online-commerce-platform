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
import { Race } from "@/components/app/race";
import { Swell } from "@/components/swell";
import { StepUpProvider } from "@/components/settings/step-up";
import { searchableMarkets, SOURCE_NAME } from "@/lib/marketplaces/search";
import { nameList } from "@/lib/domain/external";
import { SearchYourself } from "@/components/app/elsewhere-results";
import { OutsideGrid } from "@/components/app/outside-card";
import { TalkRow, talksFor } from "@/components/app/talk-row";
import { MISSION_KIND, MISSION_STATUS } from "@/components/app/mission-status";

const STYLE: Record<string, string> = { quick: "Fast", patient: "Patient", aggressive: "Aggressive", deadline: "Deadline", fixed: "Fixed price", max_price: "Maximize value", balanced: "Balanced" };
export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: m } = await db().from("missions").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!m) notFound();
  const [{ data: children }, { data: intent }, { data: events }, { data: approvals }, { data: txs }] = await Promise.all([
    db().from("missions").select("id, kind, title, status, status_reason").eq("parent_mission_id", m.id).order("created_at"),
    db().from("buying_intents").select("id, min_condition, delivery, radius_miles, required_specs, brands, alternatives, min_seller_reputation").eq("mission_id", m.id).maybeSingle(),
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
  const mp = (m.params ?? {}) as Record<string, unknown>;
  const [{ data: externals }, markets] = [m.kind === "buy" ? await db().from("external_offers").select("*").eq("mission_id", m.id).order("price_cents").limit(8) : { data: [] }, searchableMarkets()];
  const talks = await talksFor(user.id, { missionId: m.id }), talking = new Set(talks.map((t) => `${t.marketplace}:${t.external_ref}`));
  const outside = (externals ?? []).filter((o) => !talking.has(`${o.source}:${o.external_id}`)), names = nameList(markets.map((x) => x.id)), seeking = ["ACTIVE", "SEARCHING", "NEGOTIATING", "PAUSED"].includes(m.status);
  const facts: [string, string][] = [];
  if (m.budget_cents) facts.push([m.kind === "upgrade" ? "Net spend limit" : m.kind === "trade" ? "Cash limit" : "Limit, all-in", usd(m.budget_cents)]);
  if (m.target_cents) facts.push(["Hoping for", usd(m.target_cents)]);
  if (intent?.brands?.length) facts.push(["Brands", intent.brands.join(", ")]);
  if (Number(intent?.min_seller_reputation)) facts.push(["Seller rating", `${Number(intent!.min_seller_reputation).toFixed(1)} or better`]);
  if (m.min_proceeds_cents) facts.push(["Minimum proceeds", usd(m.min_proceeds_cents)]);
  if (intent) { facts.push(["Condition", `${CONDITION_LABEL[intent.min_condition as Condition]} or better`]); facts.push(["Delivery", intent.delivery === "either" ? `Shipped, or pickup within ${intent.radius_miles ?? 25} mi` : intent.delivery === "ship" ? "Shipped" : `Pickup within ${intent.radius_miles ?? 25} mi`]); }
  facts.push(["Style", STYLE[String(mp.negotiation_style ?? m.strategy)] ?? "Balanced"]);
  if (m.expires_at) facts.push(["Until", new Date(m.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })]);

  return (
    <div>
      <Link href="/missions" className="mb-6 inline-block text-[15px] font-bold"><span className="meet-line">Missions</span></Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[15px] font-semibold text-ink-2">{MISSION_KIND[m.kind]}</p>
          <h1 className="display mt-1.5 text-[30px] sm:text-[38px]"><Swell text={m.title} /></h1>
          <div className="mt-3 flex items-center gap-2"><Chip tone={s.tone} live={s.live}>{s.label}</Chip>{m.status_reason && <span className="text-[13.5px] text-muted">{m.status_reason}</span>}</div>
        </div>
      </div>
      <dl className="snap num mt-10 flex flex-wrap gap-x-10 gap-y-5">
        {facts.map(([k, v]) => <div key={k} ><dt className="text-[13px] font-medium text-ink-2">{k}</dt><dd className="wide mt-0.5 text-[19px] font-bold">{v}</dd></div>)}
      </dl>
      {(m.instruction || mp.instructions) && <p className="mt-4 rounded-[12px] bg-surface px-4 py-3 text-[14px] text-ink-2">“{String(m.instruction ?? "")}{Array.isArray(mp.instructions) ? ` ${(mp.instructions as string[]).join(" ")}` : ""}”</p>}

      {!!approvals?.length && <section className="mt-10 grid gap-3">{(approvals as Approval[]).map((a) => <ApprovalCard key={a.id} a={a} />)}</section>}

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-12">
          {!!children?.length && (
            <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Steps</h2>
              <ol className="space-y-2">{children.map((c, i) => { const cs = MISSION_STATUS[c.status] ?? { label: c.status, tone: "neutral" as const }; return (
                <li key={c.id}><Link href={`/missions/${c.id}`} className="flex items-center gap-4 rounded-[14px] border border-line px-4 py-3.5 hover:border-ink"><span className="num grid size-7 place-items-center rounded-full bg-surface text-[13px] font-semibold">{i + 1}</span><span className="flex-1"><span className="block text-[14.5px] font-medium">{c.title}</span>{c.status_reason && <span className="text-[12.5px] text-muted">{c.status_reason}</span>}</span><Chip tone={cs.tone} live={cs.live}>{cs.label}</Chip></Link></li>); })}</ol></section>
          )}
          {talks.length > 0 && <section><h2 className="wide text-[20px] font-bold leading-tight">Haggling on other marketplaces</h2><p className="mb-2 mt-1 text-[14.5px] text-ink-2">Nothing real on Amidly fit, so your agent went further. Your agent writes each message and you press send.</p><div className="snap -mx-3">{talks.map((t) => <TalkRow key={t.id} t={t} />)}</div></section>}
          <section><h2 className="wide mb-4 text-[20px] font-bold leading-tight">{m.kind === "buy" ? "Who's in the running" : "Negotiations"}</h2>
            {negs.length && m.kind === "buy" && m.budget_cents ? <Race rows={negs} limitCents={m.budget_cents} /> : negs.length ? <div className="snap -mx-3">{negs.map((n) => <NegotiationRow key={n.id} n={n} />)}</div> : <p className="text-[14px] text-muted">{["COMPLETED", "CANCELED", "EXPIRED"].includes(m.status) ? "No negotiations." : `Nobody yet. Your agent starts talking the moment something fits.${m.kind === "buy" && markets.length ? ` Your agent also checks ${markets.map((x) => x.name).join(", ")}.` : ""}`}</p>}
          </section>
          {seeking && outside.length > 0 && <section><h2 className="wide text-[20px] font-bold leading-tight">Found on {nameList([...new Set(outside.map((o) => o.source as string))])}</h2><p className="mb-5 mt-1 text-[14.5px] text-ink-2">Your agent keeps checking there while nothing on Amidly fits.</p>
            <OutsideGrid cols="grid-cols-2 md:grid-cols-3" items={outside.slice(0, 6).map((o) => ({ ref: { offerId: o.id }, id: o.external_id, market: o.source, site: SOURCE_NAME[o.source] ?? o.source, title: o.title, priceCents: o.price_cents, shippingCents: o.shipping_cents, condition: o.condition, takesOffers: o.takes_offers, image: o.image_url, url: o.url, maxCents: m.budget_cents }))} /></section>}
          {m.kind === "buy" && seeking && <SearchYourself title={m.title.replace(/^(buy|find|get)\s+(me\s+)?(an?\s+)?/i, "")} budgetCents={m.budget_cents} />}
          {!!txs?.length && (
            <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Deals</h2>
              <ul className="divide-y divide-line border-y border-line">{txs.map((t) => <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex justify-between gap-4 py-3 text-[14.5px] hover:underline"><span>{t.item_title}</span><span className="num font-medium">{t.buyer_user_id === user.id ? usd(t.total_cents) : `+${usd(t.seller_net_cents)}`}</span></Link></li>)}</ul></section>
          )}
          {candidates.length > 0 && m.kind === "buy" && (
            <section><h2 className="wide mb-1 text-[20px] font-bold leading-tight">Everything that fits</h2><p className="mb-4 text-[13.5px] text-muted">Listings that fit your mission, best fit first.</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">{candidates.map((l) => <ListingCard key={l.id} l={l} />)}</div></section>
          )}
        </div>
        <aside className="space-y-10">
          <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Steer your agent</h2><StepUpProvider><MissionControls id={m.id} status={m.status} kind={m.kind} budgetCents={m.budget_cents} autonomy={m.autonomy_override} child={!!m.parent_mission_id} /></StepUpProvider></section>
          <section><h2 className="wide mb-2 text-[20px] font-bold leading-tight">Log</h2><ActivityFeed events={(events ?? []) as never} /></section>
        </aside>
      </div>
    </div>
  );
}
