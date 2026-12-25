import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { Button, Chip, EmptyState, H2, PageHeader, TabLinks } from "@/components/ui";
import { PlanControls } from "@/components/app/mission-controls";
import { MISSION_KIND, MISSION_STATUS } from "@/components/app/mission-status";

export const metadata = { title: "Missions" };
const OPEN = ["DRAFT", "ACTIVE", "SEARCHING", "NEGOTIATING", "AWAITING_APPROVAL", "EXECUTING", "PAUSED"];

export default async function Missions({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requirePageUser();
  const show = (await searchParams).show === "done" ? "done" : "open";
  const [{ data: missions }, { data: pend }, { data: negs }] = await Promise.all([
    db().from("missions").select("id, kind, title, status, budget_cents, target_cents, min_proceeds_cents, status_reason, expires_at, updated_at, parent_mission_id").eq("user_id", user.id).is("parent_mission_id", null)
      .in("status", show === "open" ? OPEN : ["COMPLETED", "EXPIRED", "CANCELED", "FAILED"]).order("updated_at", { ascending: false }).limit(100),
    db().from("approvals").select("mission_id").eq("user_id", user.id).eq("status", "pending"),
    db().from("negotiations").select("buyer_mission_id, seller_mission_id, status").or(`buyer_user_id.eq.${user.id},seller_user_id.eq.${user.id}`).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]),
  ]);
  const { data: plans } = show === "open" ? await db().from("upgrade_plans").select("id, current_title, target_title, mode, every_months, max_net_cents, last_estimate_net_cents, next_at, status").eq("user_id", user.id).neq("status", "ended").order("created_at", { ascending: false }) : { data: [] };
  const needs = new Set((pend ?? []).map((p) => p.mission_id));
  const live = new Map<string, number>(); for (const n of negs ?? []) for (const m of [n.buyer_mission_id, n.seller_mission_id]) if (m) live.set(m, (live.get(m) ?? 0) + 1);
  return (
    <>
      <PageHeader title="Missions" description="Standing goals your agent works on around the clock." actions={<Button href="/missions/new"><Plus className="size-4" />New mission</Button>} />
      <TabLinks tabs={[{ href: "/missions", label: "In progress" }, { href: "/missions?show=done", label: "Finished" }]} active={show === "open" ? "/missions" : "/missions?show=done"} />
      {!missions?.length ? <EmptyState title={show === "open" ? "No missions running" : "Nothing finished yet"} body="Tell your agent what to find and the most you'd pay. Your agent keeps looking until one is bought, or you stop the mission." action={<Button href="/missions/new">New mission</Button>} /> : (
        <ul className="snap space-y-1">
          {missions.map((m) => {
            const status = needs.has(m.id) && OPEN.includes(m.status) ? "AWAITING_APPROVAL" : live.get(m.id) && ["ACTIVE", "SEARCHING"].includes(m.status) ? "NEGOTIATING" : m.status;
            const s = MISSION_STATUS[status] ?? { label: status, tone: "neutral" as const };
            const money = m.kind === "buy" ? `Up to ${usd(m.budget_cents)}` : m.kind === "upgrade" ? `Net up to ${usd(m.budget_cents)}` : m.kind === "trade" ? (m.budget_cents ? `Up to ${usd(m.budget_cents)} cash` : "Even swap") : m.min_proceeds_cents ? `At least ${usd(m.min_proceeds_cents)}` : null;
            return (
              <li key={m.id}>
                <Link href={`/missions/${m.id}`} className="group -mx-4 grid grid-cols-[1fr_auto] items-center gap-4 rounded-[14px] px-4 py-5 hover:bg-surface sm:grid-cols-[1fr_170px_150px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-ink-2">{MISSION_KIND[m.kind]}</p>
                    <p className="wide thicken truncate text-[21px] font-bold leading-snug">{m.title}</p>
                    {m.status_reason && <p className="mt-0.5 truncate text-[13px] text-muted">{m.status_reason}</p>}
                  </div>
                  <p className="num hidden text-[15px] font-bold sm:block">{money}{live.get(m.id) ? <span className="block text-[12.5px] text-muted">{live.get(m.id)} negotiation{live.get(m.id)! > 1 ? "s" : ""}</span> : null}</p>
                  <div className="justify-self-end"><Chip tone={s.tone} live={s.live}>{s.label}</Chip></div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {!!plans?.length && <section className="mt-12">
        <H2>Upgrades your agent is watching</H2>
        <ul className="snap space-y-1">{plans.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-4 rounded-[14px] bg-surface px-5 py-4"><div className="min-w-0 flex-1"><p className="text-[17px] font-bold">{p.current_title} to {p.target_title}</p><p className="num mt-0.5 text-[14px] text-ink-2">{p.status === "paused" ? "Paused. " : ""}{p.mode === "interval" ? `Every ${p.every_months} months, next ${new Date(p.next_at!).toLocaleDateString("en-US", { month: "long", year: "numeric" })}` : "When it's affordable"}, at most {usd(p.max_net_cents)}{p.last_estimate_net_cents !== null ? `. Right now about ${usd(Math.max(0, p.last_estimate_net_cents))}.` : "."}</p></div><Button size="sm" href={`/missions/new?plan=${p.id}`}>Start now</Button><PlanControls id={p.id} status={p.status} /></li>)}</ul>
      </section>}
    </>
  );
}
