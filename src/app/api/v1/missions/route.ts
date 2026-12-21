import { z } from "zod";
import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
export { POST } from "../../missions/route";

export const GET = route({ auth: "user_or_key", scope: "read", body: z.object({ status: z.string().max(20).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }) }, async ({ userId, body }) => {
  let q = db().from("missions").select("id, kind, title, status, status_reason, budget_cents, target_cents, autonomy_override, expires_at, created_at, completed_at, result").eq("user_id", userId).order("created_at", { ascending: false }).limit(body.limit);
  if (body.status) q = q.eq("status", body.status.toUpperCase());
  return { missions: (await q).data ?? [] };
});
