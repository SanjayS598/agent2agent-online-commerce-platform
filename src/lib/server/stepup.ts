import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { HttpError, rateLimit } from "./http";

/**
 * Step-up authentication for sensitive changes (raising spending authority, enabling autonomy,
 * deleting the account): re-verifies the password with a throwaway, non-persisting client.
 */
export async function verifyPassword(userId: string, email: string | null, password: string | undefined) {
  if (!password) throw new HttpError(401, "reauth_required", "Confirm your password to make this change.");
  if (!email) throw new HttpError(400, "reauth_unavailable", "Re-authentication isn't available for this account.");
  await rateLimit(`stepup:${userId}`, 6, 600);
  const c = createClient(publicEnv.supabaseUrl, publicEnv.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error || data.user?.id !== userId) throw new HttpError(401, "reauth_failed", "That password didn't match.");
  await c.auth.signOut({ scope: "local" }).catch(() => {});
}
