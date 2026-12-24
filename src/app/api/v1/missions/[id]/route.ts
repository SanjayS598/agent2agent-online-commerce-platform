import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
export { PATCH } from "../../../missions/[id]/route";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId, params }) => {
  const { data: m } = await db().from("missions").select("id, kind, title, instruction, status, status_reason, budget_cents, target_cents, params, expires_at, created_at, completed_at, result").eq("id", params.id).eq("user_id", userId).maybeSingle();
  if (!m) throw notFound("Mission");
  const { data: negs } = await db().from("negotiations").select("id, status, round, last_buyer_cents, last_seller_cents, agreed_cents, listing_id").or(`buyer_mission_id.eq.${m.id},seller_mission_id.eq.${m.id}`);
  return { mission: m, negotiations: negs ?? [] };
});
