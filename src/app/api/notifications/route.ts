import { z } from "zod";
import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

export const GET = route({ body: z.object({ limit: z.coerce.number().int().min(1).max(100).default(40) }) }, async ({ userId, body }) => {
  const { data } = await db().from("notifications").select("id, priority, category, title, body, link, read_at, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(body.limit);
  const { count } = await db().from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
  return { notifications: data ?? [], unread: count ?? 0 };
});

export const POST = route({ body: z.object({ ids: z.array(z.string().uuid()).max(200).optional(), all: z.boolean().optional() }) }, async ({ userId, body }) => {
  let q = db().from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null);
  if (!body.all) q = q.in("id", body.ids ?? []);
  await q;
  return { ok: true };
});
