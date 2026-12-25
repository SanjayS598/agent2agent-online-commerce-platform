import { requirePageUser, pageAgent } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { Sidebar, MobileNav } from "@/components/shell/nav";
import { Topbar } from "@/components/shell/topbar";
import { AgentDock } from "@/components/shell/agent-dock";
import { planInfo } from "@/lib/domain/plans";
import { LiveRefresh } from "@/components/shell/live-refresh";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const [agent, approvals, negs, unread, plan] = await Promise.all([
    pageAgent(user.id),
    db().from("approvals").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "pending"),
    db().from("negotiations").select("id", { count: "exact", head: true }).or(`buyer_user_id.eq.${user.id},seller_user_id.eq.${user.id}`).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]),
    db().from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null),
    planInfo(user.id),
  ]);
  const counts = { approvals: approvals.count ?? 0, negotiations: negs.count ?? 0 };
  const isStaff = user.role === "admin" || user.role === "support";
  return (
    <div className="min-h-dvh lg:pl-[240px]">
      <Sidebar pro={plan.paid} trialDays={plan.onTrial ? Math.ceil((plan.trialEnds!.getTime() - new Date().getTime()) / 864e5) : 0} counts={counts} isStaff={isStaff} agent={{ name: agent.name, handle: agent.handle, status: agent.status, mode: agent.autonomy_mode }} />
      <div className="flex min-h-dvh flex-col">
        <Topbar unread={unread.count ?? 0} agentStatus={agent.status} userName={user.displayName} avatarUrl={user.avatarUrl} />
        <main className="mx-auto w-full max-w-[1200px] flex-1 overflow-x-clip px-4 pb-40 pt-8 sm:px-8 lg:pb-28">{children}</main>
      </div>
      <MobileNav counts={counts} />
      <AgentDock agentName={agent.name} agentHandle={agent.handle} />
      <LiveRefresh userId={user.id} />
    </div>
  );
}
