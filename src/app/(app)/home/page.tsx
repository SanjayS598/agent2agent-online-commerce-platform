import { requirePageUser , pageAgent } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { negotiationRows } from "@/lib/server/negotiations";
import { ApprovalCard, type Approval } from "@/components/app/approval-card";
import { ActivityFeed } from "@/components/app/activity";
import { NegotiationRow } from "@/components/app/negotiation-row";
import { AskBar, Figures, Greeting, TwoSides } from "@/components/app/home-actions";
import { EmptyState, H2 } from "@/components/ui";
import { Suspense } from "react";
import { Field } from "@/components/field";
import { RecGrid } from "@/components/app/rec-grid";
import { recommendFor } from "@/lib/recs/engine";
import { outsideFor } from "@/lib/recs/outside";
import { FoundElsewhere } from "@/components/app/elsewhere-results";
import { TalkRow, talksFor } from "@/components/app/talk-row";
import { Tour } from "@/components/tour";

export const metadata = { title: "Home" };

const LIVE = ["ACTIVE", "SEARCHING", "NEGOTIATING", "AWAITING_APPROVAL", "EXECUTING"];

export default async function Home({ searchParams }: { searchParams: Promise<{ tour?: string }> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const agent = await pageAgent(user.id);
  const [{ data: approvals }, { data: events }, negs, { count: buying }, { count: running }, { count: listed }, { data: sold }, { data: bought }, { data: profile }, talks] = await Promise.all([
    db().from("approvals").select("id, kind, title, summary, payload, transaction_id, negotiation_id, expires_at, created_at").eq("user_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
    db().from("agent_events").select("id, type, title, detail, tone, refs, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(9),
    negotiationRows(user.id, { open: true, limit: 5 }),
    db().from("missions").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("kind", "buy").in("status", LIVE),
    db().from("missions").select("id", { count: "exact", head: true }).eq("user_id", user.id).neq("kind", "sell").is("parent_mission_id", null).in("status", LIVE),
    db().from("listings").select("id", { count: "exact", head: true }).eq("seller_user_id", user.id).eq("status", "active"),
    db().from("transactions").select("price_cents").eq("seller_user_id", user.id).eq("status", "COMPLETED"),
    db().from("transactions").select("price_cents, listings(price_cents)").eq("buyer_user_id", user.id).in("status", ["PAID", "AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "COMPLETED"]),
    db().from("profiles").select("tour_completed_at").eq("id", user.id).single(),
    talksFor(user.id, { statuses: ["your_turn", "agreed"], limit: 5 }),
  ]);
  const sales = (sold ?? []).reduce((s, t) => s + t.price_cents, 0);
  const saved = (bought ?? []).reduce((s, t) => s + Math.max(0, ((t.listings as unknown as { price_cents: number } | null)?.price_cents ?? t.price_cents) - t.price_cents), 0);
  const first = user.displayName.split(" ")[0] || "there";
  const pending = (approvals?.length ?? 0) + talks.length;
  const n = (c: number | null, one: string) => `${c || "no"} active ${one}${c === 1 ? "" : "s"}`;
  const status = agent.status !== "active" ? "Your agent is paused. Nothing moves until you resume it." : buying || listed ? `Your agent has ${n(buying, "buying mission")} and ${n(listed, "listing")}.` : "Tell your agent what to buy or sell. It deals with other agents, so you never have to message anyone.";
  const showTour = sp.tour === "1" || !profile?.tour_completed_at;

  return (
    <div className="space-y-12">
      <Tour show={showTour} steps={TOUR} />
      <section className="relative -mx-4 -mt-8 px-4 pt-8 sm:-mx-8 sm:px-8">
        <Field strength={0.55} front={0.74} gap={26} className="[mask-image:linear-gradient(to_right,transparent_30%,#000_70%,#000_90%,transparent)]" />
        <div className="relative w-fit" data-quiet><Greeting name={first} />
        <p className="mt-3 text-[16px] font-medium text-ink-2">{status}</p></div>
        <div className="relative mt-7 space-y-3"><TwoSides /><AskBar agentName={agent.name} /></div>
      </section>

      {pending > 0 && (
        <section id="approvals" className="scroll-mt-24">
          <H2>{pending === 1 ? "One thing needs you" : `${pending} things need you`}</H2>
          <div className="snap grid gap-3">{(approvals as Approval[]).map((a) => <ApprovalCard key={a.id} a={a} />)}</div>
          {talks.length > 0 && <div className="snap -mx-3 mt-2">{talks.map((t) => <TalkRow key={t.id} t={t} />)}</div>}
        </section>
      )}

      <Figures items={[{ label: "Total sales", value: sales, money: true, href: "/transactions?side=sold" }, { label: "Active missions", value: running ?? 0, href: "/missions" }, { label: "Negotiated savings", value: saved, money: true, href: "/transactions?side=bought" }]} />

      <section className="grid gap-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <H2 href="/negotiations" link="See all">Live negotiations</H2>
          {negs.length ? <div className="snap -mx-3">{negs.map((x) => <NegotiationRow key={x.id} n={x} />)}</div>
            : <EmptyState title="Nobody at the table yet" body="When your agent meets a buyer's or seller's agent, you can watch them settle it here, live." />}
        </div>
        <div className="min-w-0" data-tour="activity">
          <H2>What your agent did</H2>
          <ActivityFeed events={(events ?? []) as never} />
        </div>
      </section>

      <Suspense fallback={<section><H2>Picked for you</H2><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton aspect-[4/3.4] rounded-[14px]" />)}</div></section>}>
        <HomeRecs userId={user.id} />
      </Suspense>
    </div>
  );
}

const TOUR = [
  { target: "chat", title: "Just tell your agent", body: "Say what you want to buy or sell, like \u201cfind me a desk under $200\u201d. It talks to the other person's agent. You never talk to them." },
  { target: "activity", title: "See what it did", body: "Every offer, deal and decision shows up here. When it needs your OK, you'll see it at the top of this page." },
  { target: "recs", title: "Picked for you", body: "Chosen from your interests and what you look at. When nobody on Amidly has it, your agent searches other marketplaces too." },
  { target: "nav-marketplace", title: "Browse yourself", body: "The marketplace has everything listed. Open any item and send your agent to negotiate it." },
  { target: "stop", title: "You're always in control", body: "Emergency stop pauses your agent instantly. It never spends past the limits you set." },
];

async function HomeRecs({ userId }: { userId: string }) {
  const [all, out] = await Promise.all([recommendFor(userId, 12), outsideFor(userId, 4)]);
  const real = all.filter((r) => !r.listing.is_seeded).slice(0, 4);
  // Real things first: what's here, then what the agent found elsewhere. Demo listings only fill an empty page.
  if (!real.length && out.picks.length) return <div data-tour="recs"><FoundElsewhere p={out} cols="grid-cols-2 lg:grid-cols-4" /></div>;
  const recs = real.length ? real : all.slice(0, 4);
  if (!recs.length) return null;
  return (
    <section data-tour="recs">
      <H2 href="/marketplace" link="See more">Picked for you</H2>
      <RecGrid items={recs.map((r) => ({ listing: r.listing, reason: r.reason }))} cols="grid-cols-2 lg:grid-cols-4" />
    </section>
  );
}
