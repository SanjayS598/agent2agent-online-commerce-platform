import Link from "next/link";
import { Sparkles } from "lucide-react";
import { requirePageUser , pageAgent } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { personalizedOpportunities } from "@/lib/domain/opportunities";
import { negotiationRows } from "@/lib/server/negotiations";
import { usd } from "@/lib/money";
import { ApprovalCard, type Approval } from "@/components/app/approval-card";
import { ActivityFeed } from "@/components/app/activity";
import { NegotiationRow } from "@/components/app/negotiation-row";
import { ChatPanel } from "@/components/chat/chat-panel";
import { Panel } from "@/components/ui";

export const metadata = { title: "Home" };

function greeting() { const h = new Date().getHours(); return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; }

export default async function Home() {
  const user = await requirePageUser();
  const agent = await pageAgent(user.id);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [{ data: approvals }, { data: events }, negs, opps, { count: missions }, { data: sold }, { data: bought }] = await Promise.all([
    db().from("approvals").select("id, kind, title, summary, payload, transaction_id, negotiation_id, expires_at, created_at").eq("user_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
    db().from("agent_events").select("id, type, title, detail, tone, refs, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(14),
    negotiationRows(user.id, { open: true, limit: 6 }),
    personalizedOpportunities(user.id, 4),
    db().from("missions").select("id", { count: "exact", head: true }).eq("user_id", user.id).in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING", "AWAITING_APPROVAL", "EXECUTING"]),
    db().from("transactions").select("seller_net_cents").eq("seller_user_id", user.id).eq("status", "COMPLETED").gte("completed_at", monthStart.toISOString()),
    db().from("transactions").select("total_cents, price_cents, listing_id, listings(price_cents)").eq("buyer_user_id", user.id).in("status", ["PAID", "AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "COMPLETED"]).gte("created_at", monthStart.toISOString()),
  ]);
  const earned = (sold ?? []).reduce((s, t) => s + t.seller_net_cents, 0);
  const spent = (bought ?? []).reduce((s, t) => s + t.total_cents, 0);
  const saved = (bought ?? []).reduce((s, t) => s + Math.max(0, ((t.listings as unknown as { price_cents: number } | null)?.price_cents ?? t.price_cents) - t.price_cents), 0);
  const first = user.displayName.split(" ")[0] || "there";
  const pending = approvals?.length ?? 0;
  const status = agent.status !== "active" ? `${agent.name} is paused. Nothing moves until you resume it.`
    : pending ? `${pending} decision${pending > 1 ? "s" : ""} waiting for you. Everything else is handled.`
    : negs.length ? `${agent.name} is negotiating ${negs.length} deal${negs.length > 1 ? "s" : ""} and watching ${missions ?? 0} mission${missions === 1 ? "" : "s"}.`
    : missions ? `${agent.name} is watching ${missions} mission${missions === 1 ? "" : "s"}. Tell it what else you need.` : `${agent.name} is ready. Tell it what you want to buy, sell or trade.`;

  return (
    <div className="space-y-12">
      <section>
        <h1 className="display text-[38px] sm:text-[52px]">{greeting()}, {first}.</h1>
        <p className="mt-3 text-[16px] text-ink-2">{status}</p>
        <dl className="mt-8 grid grid-cols-3 divide-x divide-line rounded-[16px] border border-line">
          {[["Earned this month", usd(earned)], ["Spent this month", usd(spent)], ["Saved by negotiating", usd(saved)]].map(([k, v]) => (
            <div key={k} className="px-4 py-4 sm:px-6"><dt className="text-[12.5px] text-muted">{k}</dt><dd className="num wide mt-1 text-[22px] font-semibold sm:text-[28px]">{v}</dd></div>
          ))}
        </dl>
      </section>

      {pending > 0 && (
        <section>
          <h2 className="wide mb-4 text-[20px] font-semibold">Needs you</h2>
          <div className="grid gap-3">{(approvals as Approval[]).map((a) => <ApprovalCard key={a.id} a={a} />)}</div>
        </section>
      )}

      <section className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <h2 className="wide mb-4 text-[20px] font-semibold">Talk to your agent</h2>
          <Panel className="p-4"><ChatPanel agentName={agent.name} agentHandle={agent.handle} /></Panel>
        </div>
        <div className="min-w-0">
          <div className="mb-4 flex items-baseline justify-between"><h2 className="wide text-[20px] font-semibold">What happened</h2><Link href="/missions" className="text-[13px] font-medium text-muted hover:text-ink">All missions</Link></div>
          <ActivityFeed events={(events ?? []) as never} />
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-baseline justify-between"><h2 className="wide text-[20px] font-semibold">Live negotiations</h2><Link href="/negotiations" className="text-[13px] font-medium text-muted hover:text-ink">See all</Link></div>
        {negs.length ? <div className="-mx-3 divide-y divide-line">{negs.map((n) => <NegotiationRow key={n.id} n={n} />)}</div>
          : <p className="text-[14px] text-muted">No open negotiations. When your agent finds a match it starts bargaining here, live.</p>}
      </section>

      {opps.length > 0 && (
        <section>
          <h2 className="wide mb-4 text-[20px] font-semibold">Worth a look</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {opps.map((o) => (
              <Link key={o.title + o.href} href={o.href} className="flex gap-3 rounded-[16px] border border-line p-4 transition-colors hover:border-ink">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-bid" />
                <div><p className="text-[14.5px] font-semibold leading-snug">{o.title}</p><p className="mt-1 text-[13px] leading-relaxed text-muted">{o.detail}</p></div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
