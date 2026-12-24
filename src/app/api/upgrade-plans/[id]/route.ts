import { z } from "zod";
import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

export const PATCH = route({ body: z.object({ status: z.enum(["active", "paused", "ended"]) }) }, async ({ userId, params, body }) => {
  const { data } = await db().from("upgrade_plans").update({ status: body.status }).eq("id", params.id).eq("user_id", userId).neq("status", "ended").select("id");
  if (!data?.length) throw notFound("Upgrade plan");
  return { ok: true };
});
