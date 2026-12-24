import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { db } from "@/lib/supabase/admin";
import { sha256 } from "@/lib/security/crypto";

export type Role = "user" | "support" | "admin";
export interface SessionUser { id: string; email: string | null; role: Role; displayName: string; onboarded: boolean; suspended: boolean; avatarUrl: string | null }

/**
 * Verified session user. getClaims() checks the access token's ES256 signature and expiry against the
 * project's published keys (cached), so no Auth round trip per request; it never trusts an unsigned cookie.
 * Role and suspension always come fresh from the database. Cached per request.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const sb = await supabaseServer();
  const { data, error } = await sb.auth.getClaims();
  const sub = data?.claims?.sub;
  if (error || !sub) return null;
  const { data: p } = await db().from("profiles").select("role, display_name, onboarding_completed_at, suspended_at, avatar_path").eq("id", sub).maybeSingle();
  if (!p) return null;
  return { id: sub, email: (data.claims.email as string | undefined) ?? null, role: p.role as Role, displayName: p.display_name ?? "", onboarded: !!p.onboarding_completed_at, suspended: !!p.suspended_at, avatarUrl: p.avatar_path ? `/api/media/${p.avatar_path}` : null };
});

/** For server components / pages. */
export async function requirePageUser(opts: { onboarded?: boolean } = { onboarded: true }) {
  const u = await getSessionUser();
  if (!u) redirect("/login?ended=1"); // `ended` stops the proxy sending them back here
  if (u.suspended) redirect("/suspended");
  if (opts.onboarded !== false && !u.onboarded) redirect("/onboarding");
  return u;
}
export async function requirePageAdmin() {
  const u = await requirePageUser();
  if (u.role !== "admin" && u.role !== "support") redirect("/home");
  return u;
}

export const API_SCOPES = ["read", "listings:write", "missions:write", "negotiate", "transact"] as const;
export type Scope = (typeof API_SCOPES)[number];
export interface KeyPrincipal { userId: string; agentId: string; keyId: string; scopes: Scope[] }

/** External agent authentication: `Authorization: Bearer exk_…`. Keys are stored only as SHA-256 hashes. */
export async function authenticateApiKey(header: string | null): Promise<KeyPrincipal | null> {
  const m = header?.match(/^Bearer\s+(exk_[A-Za-z0-9_-]{20,})$/);
  if (!m) return null;
  const { data } = await db().from("external_agent_credentials").select("id, user_id, agent_id, scopes, expires_at, revoked_at").eq("key_hash", sha256(m[1])).maybeSingle();
  if (!data || data.revoked_at || (data.expires_at && new Date(data.expires_at) < new Date())) return null;
  const { data: prof } = await db().from("profiles").select("suspended_at").eq("id", data.user_id).single();
  if (prof?.suspended_at) return null;
  void db().from("external_agent_credentials").update({ last_used_at: new Date().toISOString() }).eq("id", data.id).then(() => {});
  return { userId: data.user_id, agentId: data.agent_id, keyId: data.id, scopes: data.scopes as Scope[] };
}

/** The signed-in user's platform agent, loaded once per request and shared by the layout and page. */
export const pageAgent = cache(async (userId: string) => (await import("@/lib/domain/missions")).agentFor(userId));
