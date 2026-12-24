import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { reputationFor } from "@/lib/domain/trust";
import { agentFor } from "@/lib/domain/missions";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId, scopes }) => {
  const agent = await agentFor(userId);
  const { data: p } = await db().from("agent_permissions").select("max_per_transaction_cents, daily_limit_cents, weekly_limit_cents, monthly_limit_cents, max_outstanding_cents, min_seller_reputation, auto_purchase_enabled, auto_sale_enabled, purchasing_paused_until").eq("user_id", userId).single();
  const reputation = await reputationFor(userId);
  return { agent: { id: agent.id, handle: agent.handle, name: agent.name, autonomy_mode: agent.autonomy_mode, status: agent.status }, limits: p, reputation, scopes };
});
