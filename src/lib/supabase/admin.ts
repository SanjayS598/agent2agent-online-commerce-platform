import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "@/lib/env";

let client: SupabaseClient | null = null;

/**
 * Service-role client. Bypasses RLS — every call site must have already
 * authorised the acting user. Never import from client components.
 */
export function db(): SupabaseClient {
  if (!client) {
    client = createClient(publicEnv.supabaseUrl, serverEnv.supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

/** Throws on a Supabase error, returns data otherwise. */
export function must<T>(res: { data: T; error: { message: string; code?: string } | null }, ctx?: string): NonNullable<T> {
  if (res.error) {
    const e = new Error(`${ctx ? ctx + ": " : ""}${res.error.message}`) as Error & { code?: string };
    e.code = res.error.code;
    throw e;
  }
  return res.data as NonNullable<T>;
}
