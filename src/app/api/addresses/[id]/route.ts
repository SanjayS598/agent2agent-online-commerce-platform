import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { AddressBody, addressRow } from "@/lib/server/schemas";

export const PUT = route({ body: AddressBody }, async ({ userId, params, body }) => {
  const { data } = await db().from("user_addresses").select("id").eq("id", params.id).eq("user_id", userId).maybeSingle();
  if (!data) throw notFound("Address");
  if (body.isDefault) await db().from("user_addresses").update({ is_default: false }).eq("user_id", userId).eq("kind", body.kind);
  await db().from("user_addresses").update({ ...addressRow(userId, body), verified: false, updated_at: new Date().toISOString() }).eq("id", params.id);
  return { ok: true };
});

export const DELETE = route({}, async ({ userId, params }) => {
  const { data } = await db().from("user_addresses").delete().eq("id", params.id).eq("user_id", userId).select("id");
  if (!data?.length) throw notFound("Address");
  return { ok: true };
});
