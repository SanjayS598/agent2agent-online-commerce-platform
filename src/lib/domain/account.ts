import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { encryptSecret, hint, randomToken, sha256 } from "@/lib/security/crypto";
import { logActivity, notify } from "./activity";
import { agentFor, setMissionState } from "./missions";
import { cancelTransaction } from "./transactions";
import { emit } from "./events";
import { syncFloorsFor } from "./selling";
import { LIVE_MISSION, OPEN_NEGOTIATION } from "./states";
import { HttpError, conflict } from "@/lib/errors";
import type { Scope } from "@/lib/server/auth";

// ───────────────────────────── spending authority ─────────────────────────────

export interface PermissionPatch {
  max_per_transaction_cents?: number; daily_limit_cents?: number; weekly_limit_cents?: number; monthly_limit_cents?: number;
  max_shipping_cents?: number; approval_threshold_cents?: number; auto_purchase_enabled?: boolean; auto_sale_enabled?: boolean;
  max_outstanding_cents?: number; min_seller_reputation?: number;
  auto_purchase_categories?: string[]; restricted_categories?: string[]; default_payment_method_id?: string | null; default_payout_account_id?: string | null;
}
const LIMIT_KEYS = ["max_per_transaction_cents", "daily_limit_cents", "weekly_limit_cents", "monthly_limit_cents", "max_shipping_cents", "max_outstanding_cents"] as const;

/** True if the patch grants the agent more authority than it has now (requires step-up re-authentication). */
export function isEscalation(before: Record<string, unknown>, patch: PermissionPatch): boolean {
  for (const k of LIMIT_KEYS) if (patch[k] !== undefined && patch[k]! > Number(before[k])) return true;
  if (patch.approval_threshold_cents !== undefined && patch.approval_threshold_cents > Number(before.approval_threshold_cents)) return true;
  if (patch.min_seller_reputation !== undefined && patch.min_seller_reputation < Number(before.min_seller_reputation)) return true;
  if (patch.auto_purchase_enabled && !before.auto_purchase_enabled) return true;
  if (patch.auto_sale_enabled && !before.auto_sale_enabled) return true;
  // An empty list means every category, so clearing it widens authority and filling an empty one narrows it.
  const was = before.auto_purchase_categories as string[], next = patch.auto_purchase_categories;
  if (next && was.length && (!next.length || next.some((c) => !was.includes(c)))) return true;
  if (patch.restricted_categories && (before.restricted_categories as string[]).some((c) => !patch.restricted_categories!.includes(c))) return true;
  return false;
}

export async function updatePermissions(userId: string, patch: PermissionPatch, expectedVersion: number, meta: { actor: "user" | "admin" | "system"; ip?: string; reason?: string }) {
  const before = must(await db().from("agent_permissions").select("*").eq("user_id", userId).single(), "permissions");
  if (before.version !== expectedVersion) throw conflict("These settings changed in another session. Reload and try again.", "stale_version");
  const next = { ...before, ...patch };
  if (next.daily_limit_cents > next.weekly_limit_cents || next.weekly_limit_cents > next.monthly_limit_cents) throw new HttpError(400, "invalid_limits", "The daily limit can't be above the weekly one, or the weekly above the monthly.");
  if (next.max_per_transaction_cents > next.daily_limit_cents) throw new HttpError(400, "invalid_limits", "The per-purchase limit can't exceed the daily limit.");
  for (const k of ["default_payment_method_id", "default_payout_account_id"] as const) {
    if (patch[k]) {
      const table = k === "default_payment_method_id" ? "payment_methods" : "payout_accounts";
      const { data } = await db().from(table).select("id").eq("id", patch[k]!).eq("user_id", userId).maybeSingle();
      if (!data) throw new HttpError(400, "invalid_reference", "That payment account isn't yours.");
    }
  }
  const { data: updated } = await db().from("agent_permissions").update({ ...patch, version: before.version + 1, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("version", expectedVersion).select("*").maybeSingle();
  if (!updated) throw conflict("These settings changed in another session. Reload and try again.", "stale_version");
  await db().from("permission_changes").insert({ user_id: userId, actor: meta.actor, before, after: updated, reason: meta.reason ?? null, ip: meta.ip ?? null });
  const escal = isEscalation(before, patch);
  await logActivity({ userId, type: "permissions.changed", title: escal ? "Spending authority increased" : "Spending authority updated", detail: `Per purchase ${usd(updated.max_per_transaction_cents)}, daily ${usd(updated.daily_limit_cents)}, monthly ${usd(updated.monthly_limit_cents)}`, tone: escal ? "attention" : "neutral" });
  if (escal) await notify({ userId, priority: "important", title: "Your agent's spending authority changed", body: "If this wasn't you, use Emergency stop and change your password.", link: "/settings?tab=permissions" });
  return updated;
}

export async function setAutonomy(userId: string, mode: "scout" | "negotiate" | "autonomous") {
  const agent = await agentFor(userId);
  await db().from("agents").update({ autonomy_mode: mode }).eq("id", agent.id);
  await db().from("permission_changes").insert({ user_id: userId, actor: "user", before: { autonomy_mode: agent.autonomy_mode }, after: { autonomy_mode: mode } });
  await logActivity({ userId, agentId: agent.id, type: "agent.autonomy", title: `Autonomy set to ${mode}`, detail: mode === "autonomous" ? "Your agent may complete deals within your spending limits." : mode === "negotiate" ? "Your agent negotiates; you approve final deals." : "Your agent only finds and reports opportunities." });
}

/**
 * Emergency stop. Pauses the agent, every live mission and negotiation, cancels unpaid deals, turns off buying and
 * selling without approval, and (unless told otherwise) revokes every external agent key.
 */
export async function emergencyStop(userId: string, opts: { revokeKeys?: boolean } = {}) {
  const agent = await agentFor(userId);
  await db().from("agents").update({ status: "paused", paused_until: null, pause_reason: "Emergency stop" }).eq("id", agent.id);
  const { data: missions } = await db().from("missions").select("id").eq("user_id", userId).in("status", [...LIVE_MISSION]);
  for (const m of missions ?? []) await setMissionState(m.id, userId, "pause").catch(() => {});
  await db().from("negotiations").update({ buyer_paused: true }).eq("buyer_user_id", userId).in("status", OPEN_NEGOTIATION);
  await db().from("negotiations").update({ seller_paused: true }).eq("seller_user_id", userId).in("status", OPEN_NEGOTIATION);
  const { data: holds } = await db().from("spending_reservations").select("id, transaction_id").eq("user_id", userId).eq("status", "held");
  for (const h of holds ?? []) if (!h.transaction_id) await db().rpc("settle_spend", { p_reservation: h.id, p_status: "released" });
  const { data: unpaid } = await db().from("transactions").select("id").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).in("status", ["PENDING_AUTHORIZATION", "PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"]);
  let canceled = 0;
  for (const t of unpaid ?? []) if (await cancelTransaction(t.id, "Stopped by a participant.").catch(() => false)) canceled++;
  const { data: perms } = await db().from("agent_permissions").select("*").eq("user_id", userId).single();
  if (perms && (perms.auto_purchase_enabled || perms.auto_sale_enabled)) {
    await db().from("agent_permissions").update({ auto_purchase_enabled: false, auto_sale_enabled: false, version: perms.version + 1, updated_at: new Date().toISOString() }).eq("user_id", userId);
    await db().from("permission_changes").insert({ user_id: userId, actor: "user", before: perms, after: { ...perms, auto_purchase_enabled: false, auto_sale_enabled: false }, reason: "Emergency stop" });
  }
  let keys = 0;
  if (opts.revokeKeys !== false) keys = (await db().from("external_agent_credentials").update({ revoked_at: new Date().toISOString(), revoked_reason: "Emergency stop" }).eq("user_id", userId).is("revoked_at", null).select("id")).data?.length ?? 0;
  await logActivity({ userId, agentId: agent.id, type: "agent.stopped", title: "Emergency stop", detail: `Paused ${missions?.length ?? 0} missions, canceled ${canceled} unpaid ${canceled === 1 ? "deal" : "deals"}, turned off buying and selling without approval, and revoked ${keys} external ${keys === 1 ? "key" : "keys"}. Paid orders continue so nobody is left mid-delivery.`, tone: "negative" });
  await notify({ userId, priority: "important", title: "Agent stopped", body: "Nothing will be bought, sold or negotiated until you resume.", link: "/home" });
  return { pausedMissions: missions?.length ?? 0, canceledDeals: canceled, revokedKeys: keys };
}

export async function resumeAgent(userId: string) {
  const agent = await agentFor(userId);
  await db().from("agents").update({ status: "active", paused_until: null, pause_reason: null }).eq("id", agent.id);
  const { data: missions } = await db().from("missions").select("id").eq("user_id", userId).eq("status", "PAUSED");
  for (const m of missions ?? []) await setMissionState(m.id, userId, "resume").catch(() => {});
  await db().from("negotiations").update({ buyer_paused: false }).eq("buyer_user_id", userId).in("status", OPEN_NEGOTIATION);
  await db().from("negotiations").update({ seller_paused: false }).eq("seller_user_id", userId).in("status", OPEN_NEGOTIATION);
  await logActivity({ userId, agentId: agent.id, type: "agent.resumed", title: "Agent resumed", tone: "positive" });
  return { resumedMissions: missions?.length ?? 0 };
}

// ───────────────────────────── external agent keys ─────────────────────────────

export async function createApiKey(userId: string, name: string, scopes: Scope[], expiresInDays: number | null) {
  const agent = await agentFor(userId);
  const { count } = await db().from("external_agent_credentials").select("id", { count: "exact", head: true }).eq("user_id", userId).is("revoked_at", null);
  if ((count ?? 0) >= 10) throw new HttpError(400, "too_many_keys", "Revoke an existing key first (10 active keys max).");
  const secret = `exk_${randomToken(30)}`;
  const row = must(await db().from("external_agent_credentials").insert({
    user_id: userId, agent_id: agent.id, name, key_prefix: secret.slice(0, 12), key_hash: sha256(secret), scopes,
    expires_at: expiresInDays ? new Date(Date.now() + expiresInDays * 864e5).toISOString() : null,
  }).select("id, name, key_prefix, scopes, expires_at, created_at").single(), "key");
  await logActivity({ userId, type: "developer.key_created", title: `API key created: ${name}`, detail: `Scopes: ${scopes.join(", ")}`, tone: "attention" });
  return { ...row, secret };
}

export async function revokeApiKey(userId: string, keyId: string) {
  const { data } = await db().from("external_agent_credentials").update({ revoked_at: new Date().toISOString(), revoked_reason: "Revoked by owner" }).eq("id", keyId).eq("user_id", userId).is("revoked_at", null).select("name").maybeSingle();
  if (!data) throw new HttpError(404, "not_found", "Key not found");
  await logActivity({ userId, type: "developer.key_revoked", title: `API key revoked: ${data.name}` });
}

// ───────────────────────────── AI providers ─────────────────────────────

/** Whose AI the agent uses decides the seller fee and what Pro costs. Call after any change to that. */
export async function aiChanged(userId: string) {
  await syncFloorsFor(userId);
  await emit("plan.reprice", { user_id: userId }); // through the queue, so a hiccup at Stripe is retried
}

export async function saveAiConnection(userId: string, c: { provider: string; label: string; model?: string | null; baseUrl?: string | null; apiKey: string; makeDefault: boolean; fallbackAuthorized: boolean; monthlyTokenBudget?: number | null }) {
  if (c.makeDefault) await db().from("ai_provider_connections").update({ is_default: false }).eq("user_id", userId);
  const row = must(await db().from("ai_provider_connections").insert({
    user_id: userId, provider: c.provider, label: c.label, model: c.model ?? null, base_url: c.baseUrl ?? null,
    credential_ciphertext: c.apiKey ? encryptSecret(c.apiKey) : null, credential_hint: c.apiKey ? hint(c.apiKey) : "none", status: "active", is_default: c.makeDefault,
    fallback_authorized: c.fallbackAuthorized, monthly_token_budget: c.monthlyTokenBudget ?? null,
  }).select("id, provider, label, model, credential_hint, status, is_default").single(), "connection");
  await aiChanged(userId);
  await logActivity({ userId, type: "ai.connected", title: `Connected ${c.label}`, detail: c.makeDefault ? "Now your agent's default reasoning provider." : undefined });
  return row;
}

export async function setDefaultAi(userId: string, connectionId: string) {
  const { data } = await db().from("ai_provider_connections").select("id").eq("id", connectionId).eq("user_id", userId).maybeSingle();
  if (!data) throw new HttpError(404, "not_found", "Connection not found");
  await db().from("ai_provider_connections").update({ is_default: false }).eq("user_id", userId);
  await db().from("ai_provider_connections").update({ is_default: true }).eq("id", connectionId);
  await aiChanged(userId);
}

/** Signing in again replaces an earlier connection to the same place whose key stopped working. */
export async function replaceBrokenAi(userId: string, baseUrl: string) {
  await db().from("ai_provider_connections").delete().eq("user_id", userId).eq("base_url", baseUrl).eq("status", "error").eq("is_default", false);
}

export async function deleteAiConnection(userId: string, connectionId: string) {
  const { data } = await db().from("ai_provider_connections").select("provider, is_default").eq("id", connectionId).eq("user_id", userId).maybeSingle();
  if (!data) throw new HttpError(404, "not_found", "Connection not found");
  if (data.provider === "platform") throw new HttpError(400, "cannot_delete", "Platform AI can't be removed (it costs you nothing unless selected).");
  await db().from("ai_provider_connections").delete().eq("id", connectionId);
  if (data.is_default) await db().from("ai_provider_connections").update({ is_default: true }).eq("user_id", userId).eq("provider", "platform");
  await aiChanged(userId);
}

// ───────────────────────────── data rights ─────────────────────────────

const EXPORT_TABLES: [string, string][] = [
  ["profiles", "id"], ["agents", "user_id"], ["agent_preferences", "user_id"], ["agent_permissions", "user_id"], ["permission_changes", "user_id"],
  ["user_addresses", "user_id"], ["fulfillment_preferences", "user_id"], ["inventory_items", "user_id"], ["listings", "seller_user_id"],
  ["listing_private", "seller_user_id"], ["missions", "user_id"], ["buying_intents", "user_id"], ["intent_private", "user_id"],
  ["approvals", "user_id"], ["agent_events", "user_id"], ["chat_messages", "user_id"], ["notifications", "user_id"], ["provider_usage", "user_id"],
  ["wishlist_items", "user_id"], ["external_postings", "user_id"], ["external_talks", "user_id"], ["external_offers", "user_id"], ["upgrade_plans", "user_id"], ["subscriptions", "user_id"], ["ledger_entries", "user_id"], ["reports", "reporter_user_id"],
];

export async function exportAccount(userId: string) {
  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), format: "amidly-export-v1" };
  for (const [t, col] of EXPORT_TABLES) out[t] = (await db().from(t).select("*").eq(col, userId).limit(5000)).data ?? [];
  out.negotiations = (await db().from("negotiations").select("*").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`)).data ?? [];
  out.transactions = (await db().from("transactions").select("*").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`)).data ?? [];
  // Never export secrets, even ciphertext.
  out.ai_provider_connections = (await db().from("ai_provider_connections").select("id, provider, label, model, credential_hint, status, is_default, created_at").eq("user_id", userId)).data ?? [];
  out.external_agent_credentials = (await db().from("external_agent_credentials").select("id, name, key_prefix, scopes, created_at, revoked_at").eq("user_id", userId)).data ?? [];
  out.marketplace_connections = (await db().from("marketplace_connections").select("marketplace, status, account_name, created_at").eq("user_id", userId)).data ?? [];
  out.payment_methods = (await db().from("payment_methods").select("id, kind, brand, last4, exp_month, exp_year, is_default, created_at").eq("user_id", userId)).data ?? [];
  return out;
}

/** Deletes the account. Blocked while transactions are open (money or goods in flight). Completed transaction records are retained in anonymised form for the counterparty's records. */
export async function deleteAccount(userId: string) {
  const { count } = await db().from("transactions").select("id", { count: "exact", head: true })
    .or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`)
    .in("status", ["PENDING_AUTHORIZATION", "PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED", "PAID", "AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "DISPUTED"]);
  if (count) throw new HttpError(409, "open_transactions", `You have ${count} transaction(s) in progress. Complete or cancel them first.`);
  // Only an admin can make another one, so the last one has to hand over first.
  const { data: admins } = await db().from("profiles").select("id").eq("role", "admin").is("deleted_at", null).limit(2);
  if (admins?.length === 1 && admins[0].id === userId) throw new HttpError(409, "last_admin", "You're the only admin. Make someone else an admin before deleting your account.");
  await emergencyStop(userId).catch(() => {});
  await db().from("listings").update({ status: "withdrawn" }).eq("seller_user_id", userId).in("status", ["active", "draft"]);
  await db().from("external_agent_credentials").update({ revoked_at: new Date().toISOString(), revoked_reason: "Account deleted" }).eq("user_id", userId).is("revoked_at", null);
  await db().from("ai_provider_connections").delete().eq("user_id", userId);
  await db().from("marketplace_connections").delete().eq("user_id", userId); // left from when accounts elsewhere could be connected
  const { error } = await db().auth.admin.deleteUser(userId);
  if (error) {
    // Fall back to anonymisation if hard delete is blocked by retained transaction records.
    await db().from("profiles").update({ display_name: "Deleted user", handle: null, avatar_url: null, city: null, region: null, postal_code: null, lat: null, lng: null, deleted_at: new Date().toISOString(), suspended_at: new Date().toISOString() }).eq("id", userId);
    await db().from("user_addresses").delete().eq("user_id", userId);
    await db().from("chat_messages").delete().eq("user_id", userId);
    await db().auth.admin.updateUserById(userId, { ban_duration: "876000h", email: `deleted+${userId}@invalid.exchange` });
  }
}
