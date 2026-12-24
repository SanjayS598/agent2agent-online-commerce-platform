import { z } from "zod";
import { route, zText, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { createApiKey } from "@/lib/domain/account";
import { API_SCOPES } from "@/lib/server/auth";
import { verifyPassword } from "@/lib/server/stepup";

export const GET = route({}, async ({ userId }) => {
  const { data } = await db().from("external_agent_credentials").select("id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at").eq("user_id", userId).order("created_at", { ascending: false });
  return { keys: data ?? [] };
});

export const POST = route({
  rate: [5, 60],
  body: z.object({ name: zText(60).min(1), scopes: z.array(z.enum(API_SCOPES)).min(1), expiresInDays: z.number().int().min(1).max(365).nullable().default(90), password: z.string().max(200).optional() }),
}, async ({ user, userId, body, via }) => {
  if (via !== "session") throw forbidden("Keys can only be created in the app.");
  // Keys that can move money require re-authentication.
  if (body.scopes.includes("transact") || body.scopes.includes("negotiate")) await verifyPassword(userId, user!.email, body.password);
  return createApiKey(userId, body.name, body.scopes, body.expiresInDays);
});
