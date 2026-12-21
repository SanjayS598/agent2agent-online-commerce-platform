import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { Button, Chip, EmptyState, PageHeader, TabLinks } from "@/components/ui";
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
  const needs = new Set((pend ?? []).map((p) => p.mission_id));
  const live = new Map<string, number>(); for (const n of negs ?? []) for (const m of [n.buyer_mission_id, n.seller_mission_id]) if (m) live.set(m, (live.get(m) ?? 0) + 1);
  return (
    <>
      <PageHeader title="Missions" description="Standing goals your agent works on around the clock." actions={<Button href="/missions/new"><Plus className="size-4" />New mission</Button>} />
      <TabLinks tabs={[{ href: "/missions", label: "In progress" }, { href: "/missions?show=done", label: "Finished" }]} active={show === "open" ? "/missions" : "/missions?show=done"} />
      {!missions?.length ? <EmptyState title={show === "open" ? "No missions running" : "Nothing finished yet"} body="Try “find me a PS5 under $400” in the chat, or start one here." action={<Button href="/missions/new">New mission</Button>} /> : (
        <ul className="divide-y divide-line border-y border-line">
          {missions.map((m) => {
            const status = needs.has(m.id) && OPEN.includes(m.status) ? "AWAITING_APPROVAL" : live.get(m.id) && ["ACTIVE", "SEARCHING"].includes(m.status) ? "NEGOTIATING" : m.status;
            const s = MISSION_STATUS[status] ?? { label: status, tone: "neutral" as const };
            const money = m.kind === "buy" ? `Up to ${usd(m.budget_cents)}` : m.kind === "upgrade" ? `Net up to ${usd(m.budget_cents)}` : m.kind === "trade" ? (m.budget_cents ? `Up to ${usd(m.budget_cents)} cash` : "Even swap") : m.min_proceeds_cents ? `At least ${usd(m.min_proceeds_cents)}` : null;
            return (
              <li key={m.id}>
                <Link href={`/missions/${m.id}`} className="-mx-3 grid grid-cols-[1fr_auto] items-center gap-4 rounded-[12px] px-3 py-4 hover:bg-surface sm:grid-cols-[1fr_160px_150px]">
                  <div className="min-w-0">
                    <p className="text-[12.5px] text-muted">{MISSION_KIND[m.kind]}</p>
                    <p className="truncate text-[15.5px] font-semibold">{m.title}</p>
                    {m.status_reason && <p className="mt-0.5 truncate text-[13px] text-muted">{m.status_reason}</p>}
                  </div>
                  <p className="num hidden text-[14px] text-ink-2 sm:block">{money}{live.get(m.id) ? <span className="block text-[12.5px] text-muted">{live.get(m.id)} negotiation{live.get(m.id)! > 1 ? "s" : ""}</span> : null}</p>
                  <div className="justify-self-end"><Chip tone={s.tone} live={s.live}>{s.label}</Chip></div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
