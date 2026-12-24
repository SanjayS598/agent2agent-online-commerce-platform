import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("approvals").select("id, kind, status, title, summary, payload, negotiation_id, transaction_id, listing_id, expires_at, created_at").eq("user_id", userId).eq("status", "pending").order("created_at", { ascending: false });
  return { approvals: data ?? [] };
});
