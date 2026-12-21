import "server-only";
import { randomInt } from "node:crypto";
import { db, must } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { CATEGORY_BY_SLUG } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { emit } from "./events";
import { logActivity, notify } from "./activity";
import { quoteDeal } from "./fees";
import { recordObservation } from "./pricing";
import { effectiveAutonomy, resumeBuyerMission } from "./negotiation/engine";
import { OPEN_NEGOTIATION } from "./states";
import { estimateShipping, shippingProvider, type Address } from "@/lib/shipping/provider";
import { paymentProvider } from "@/lib/payments/provider";
import type { Agent, Listing, Mission, Negotiation, Permissions, Transaction } from "./types";
import { recordSignal } from "@/lib/recs/engine";

// ──────────────────────────────────────────────────────────────────────────
// Authorization (deterministic — no model involvement)
// ──────────────────────────────────────────────────────────────────────────

export type PurchaseDecision = { mode: "autonomous" } | { mode: "approval"; reason: string } | { mode: "blocked"; reason: string };

export function evaluatePurchase(input: {
  autonomy: "scout" | "negotiate" | "autonomous"; perms: Permissions; category: string; totalCents: number; shippingCents: number;
}): PurchaseDecision {
  const { perms } = input;
  if (perms.purchasing_paused_until && new Date(perms.purchasing_paused_until) > new Date()) return { mode: "blocked", reason: "Purchasing is paused" };
  if (perms.restricted_categories.includes(input.category)) return { mode: "blocked", reason: `${input.category} is a restricted category` };
  if (input.autonomy !== "autonomous") return { mode: "approval", reason: "Your agent is set to negotiate and ask before buying" };
  if (!perms.auto_purchase_enabled) return { mode: "approval", reason: "Automatic purchases are turned off" };
  if (perms.auto_purchase_categories.length && !perms.auto_purchase_categories.includes(input.category)) return { mode: "approval", reason: `Automatic purchases aren't enabled for ${input.category}` };
  if (input.totalCents > perms.max_per_transaction_cents) return { mode: "approval", reason: `Total ${usd(input.totalCents)} is above your ${usd(perms.max_per_transaction_cents)} per-purchase limit` };
  if (perms.approval_threshold_cents > 0 && input.totalCents >= perms.approval_threshold_cents) return { mode: "approval", reason: `Purchases over ${usd(perms.approval_threshold_cents)} need your approval` };
  if (input.shippingCents > perms.max_shipping_cents) return { mode: "approval", reason: `Shipping ${usd(input.shippingCents)} exceeds your ${usd(perms.max_shipping_cents)} shipping limit` };
  return { mode: "autonomous" };
}

export function evaluateSale(input: { autonomy: "scout" | "negotiate" | "autonomous"; autoSaleEnabled: boolean; listingAutoSell: boolean; priceCents: number; minCents: number | null }): { mode: "autonomous" } | { mode: "approval"; reason: string } {
  if (input.minCents !== null && input.priceCents < input.minCents) return { mode: "approval", reason: "Below your minimum price" };
  if (input.listingAutoSell) return { mode: "autonomous" };
  if (input.autonomy === "autonomous" && input.autoSaleEnabled) return { mode: "autonomous" };
  return { mode: "approval", reason: "You asked to approve sales for this listing" };
}

const LIMIT_REASON: Record<string, string> = {
  per_transaction_limit: "exceeds your per-purchase limit",
  daily_limit: "would exceed your daily spending limit",
  weekly_limit: "would exceed your weekly spending limit",
  monthly_limit: "would exceed your monthly spending limit",
  mission_budget_exceeded: "would exceed this mission's budget",
  purchasing_paused: "purchasing is paused",
};

// ──────────────────────────────────────────────────────────────────────────
// Commit an agreed negotiation
// ──────────────────────────────────────────────────────────────────────────

export async function commitDeal(negotiationId: string) {
  const existing = await db().from("transactions").select("id").eq("negotiation_id", negotiationId).maybeSingle();
  if (existing.data) return existing.data.id as string;
  const n = must(await db().from("negotiations").select("*").eq("id", negotiationId).single(), "neg") as Negotiation;
  if (n.status !== "ACCEPTED" || !n.agreed_cents) return null;
  const l = must(await db().from("listings").select("*").eq("id", n.listing_id).single(), "listing") as Listing;
  const [buyerAgent, sellerAgent] = await Promise.all([
    db().from("agents").select("*").eq("id", n.buyer_agent_id).single().then((r) => r.data as Agent),
    db().from("agents").select("*").eq("id", n.seller_agent_id).single().then((r) => r.data as Agent),
  ]);
  const buyerMission = n.buyer_mission_id ? ((await db().from("missions").select("*").eq("id", n.buyer_mission_id).single()).data as Mission) : null;
  const buyerPerms = must(await db().from("agent_permissions").select("*").eq("user_id", n.buyer_user_id).single(), "perms") as Permissions;
  const sellerPerms = must(await db().from("agent_permissions").select("*").eq("user_id", n.seller_user_id).single(), "perms") as Permissions;
  const lp = (await db().from("listing_private").select("*").eq("listing_id", l.id).maybeSingle()).data;
  const buyerProfile = (await db().from("profiles").select("region, postal_code").eq("id", n.buyer_user_id).single()).data;

  const shipping = n.delivery_method === "ship"
    ? await estimateShipping(l.postal_code, buyerProfile?.postal_code ?? null, l.weight_oz ?? CATEGORY_BY_SLUG[l.category]?.defaultWeightOz ?? 48) : 0;
  const quote = quoteDeal({ priceCents: n.agreed_cents, shippingCents: shipping, shippingPaidBy: l.shipping_payer, buyerRegion: buyerProfile?.region, platformFeeBps: serverEnv.platformFeeBps });

  const abort = async (reason: string) => {
    await db().from("negotiations").update({ status: "CANCELED", status_reason: reason }).eq("id", n.id).eq("status", "ACCEPTED");
    await db().from("negotiation_messages").insert({ negotiation_id: n.id, sender_agent_id: n.buyer_agent_id, recipient_agent_id: n.seller_agent_id, side: "system", type: "system", body: reason });
    for (const u of [n.buyer_user_id, n.seller_user_id]) await logActivity({ userId: u, type: "transaction.aborted", title: `Deal for ${l.title} could not proceed`, detail: reason, tone: "negative", refs: { negotiation_id: n.id } });
    await db().from("missions").update({ status: "SEARCHING" }).eq("id", n.buyer_mission_id ?? "00000000-0000-0000-0000-000000000000").in("status", ["EXECUTING", "AWAITING_APPROVAL"]);
    await resumeBuyerMission(n.buyer_mission_id);
    return null;
  };

  // 1. Mission lock: one deal per buying mission, even with parallel negotiations.
  if (buyerMission) {
    const lock = await db().from("missions").update({ status: "EXECUTING" }).eq("id", buyerMission.id).in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING"]).select("id");
    if (!lock.data?.length) return abort("The buyer's agent already secured another item for this mission.");
  }
  // 2. Inventory lock: atomic, prevents double-selling.
  const res = must(await db().rpc("reserve_listing", { p_listing: l.id, p_negotiation: n.id, p_buyer: n.buyer_user_id, p_ttl_minutes: 90 }), "reserve") as { ok: boolean; code?: string; reservation_id?: string };
  if (!res.ok) return abort(res.code === "already_reserved" || res.code === "listing_unavailable" ? "The item was just reserved by another buyer." : `Reservation failed (${res.code}).`);

  // 3. Close competing negotiations on both sides.
  const competing = await db().from("negotiations").select("id, buyer_user_id, buyer_mission_id").or(`listing_id.eq.${l.id}${buyerMission ? `,buyer_mission_id.eq.${buyerMission.id}` : ""}`).neq("id", n.id).in("status", OPEN_NEGOTIATION);
  for (const c of competing.data ?? []) {
    await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: "Counterparty committed elsewhere", turn: null }).eq("id", c.id).in("status", OPEN_NEGOTIATION);
    await db().from("negotiation_messages").insert({ negotiation_id: c.id, sender_agent_id: n.buyer_agent_id, recipient_agent_id: n.seller_agent_id, side: "system", type: "withdrawal", body: "This negotiation closed because the other party committed to a different deal." });
    if (c.buyer_mission_id && c.buyer_mission_id !== buyerMission?.id) await resumeBuyerMission(c.buyer_mission_id);
  }

  // 4. Authorization (both sides), then spending reservation.
  const buyerDecision = evaluatePurchase({ autonomy: effectiveAutonomy(buyerAgent, buyerMission), perms: buyerPerms, category: l.category, totalCents: quote.totalCents, shippingCents: l.shipping_payer === "seller" ? 0 : shipping });
  if (buyerDecision.mode === "blocked") {
    await db().rpc("release_listing", { p_reservation: res.reservation_id, p_reason: "released" });
    return abort(`Purchase blocked: ${buyerDecision.reason}.`);
  }
  const sellerMission = n.seller_mission_id ? ((await db().from("missions").select("*").eq("id", n.seller_mission_id).single()).data as Mission) : null;
  const saleDecision = evaluateSale({ autonomy: effectiveAutonomy(sellerAgent, sellerMission), autoSaleEnabled: sellerPerms.auto_sale_enabled, listingAutoSell: !!lp?.auto_sell, priceCents: n.agreed_cents, minCents: lp?.min_price_cents ?? null });

  let spendId: string | null = null;
  let buyerNeedsApproval = buyerDecision.mode === "approval";
  let buyerReason = buyerDecision.mode === "approval" ? buyerDecision.reason : "";
  if (buyerDecision.mode === "autonomous") {
    const spend = must(await db().rpc("reserve_spend", { p_user: n.buyer_user_id, p_amount: quote.totalCents, p_mission: buyerMission?.id ?? null, p_negotiation: n.id, p_idempotency_key: `spend:${n.id}`, p_enforce_limits: true, p_ttl_minutes: 120 }), "spend") as { ok: boolean; code: string; reservation_id?: string };
    if (spend.ok) spendId = spend.reservation_id!;
    else if (spend.code === "mission_budget_exceeded" || spend.code === "purchasing_paused") {
      await db().rpc("release_listing", { p_reservation: res.reservation_id, p_reason: "released" });
      return abort(`Purchase ${LIMIT_REASON[spend.code]}.`);
    } else { buyerNeedsApproval = true; buyerReason = `This purchase ${LIMIT_REASON[spend.code] ?? spend.code}`; }
  }
  const sellerNeedsApproval = saleDecision.mode === "approval";
  const approvalsRequired = [...(buyerNeedsApproval ? ["buyer"] : []), ...(sellerNeedsApproval ? ["seller"] : [])];

  const tx = must(await db().from("transactions").insert({
    negotiation_id: n.id, listing_id: l.id, buyer_user_id: n.buyer_user_id, seller_user_id: n.seller_user_id,
    buyer_agent_id: n.buyer_agent_id, seller_agent_id: n.seller_agent_id, buyer_mission_id: n.buyer_mission_id, seller_mission_id: n.seller_mission_id,
    item_title: l.title, price_cents: quote.priceCents, shipping_cents: quote.shippingCents, tax_cents: quote.taxCents, buyer_fee_cents: quote.buyerFeeCents,
    platform_fee_cents: quote.platformFeeCents, total_cents: quote.totalCents, seller_net_cents: quote.sellerNetCents,
    delivery_method: n.delivery_method ?? "ship", terms: { ...(n.agreed_terms ?? {}), shipping_paid_by: l.shipping_payer },
    status: "PENDING_AUTHORIZATION", authorization_mode: approvalsRequired.length ? "user_approved" : "autonomous",
    spending_reservation_id: spendId, reservation_id: res.reservation_id, idempotency_key: `tx:${n.id}`,
    is_simulated: paymentProvider().sandbox, approvals_required: approvalsRequired,
  }).select("*").single(), "tx insert") as Transaction;
  if (spendId) await db().from("spending_reservations").update({ transaction_id: tx.id }).eq("id", spendId);

  if (buyerNeedsApproval) {
    await db().from("approvals").insert({
      user_id: n.buyer_user_id, kind: "purchase", title: `Approve purchase: ${l.title}`,
      summary: `Your agent negotiated ${usd(quote.priceCents)} (asking was ${usd(l.price_cents)}). All-in total ${usd(quote.totalCents)}. ${buyerReason}.`,
      payload: { quote, reason: buyerReason, listing_id: l.id }, negotiation_id: n.id, transaction_id: tx.id, mission_id: n.buyer_mission_id, listing_id: l.id,
      expires_at: new Date(Date.now() + 80 * 60e3).toISOString(),
    });
    await notify({ userId: n.buyer_user_id, priority: "action", title: `Approve ${l.title} for ${usd(quote.totalCents)}?`, body: buyerReason, link: `/transactions/${tx.id}` });
    if (n.buyer_mission_id) await db().from("missions").update({ status: "AWAITING_APPROVAL" }).eq("id", n.buyer_mission_id).eq("status", "EXECUTING");
  }
  if (sellerNeedsApproval) {
    await db().from("approvals").insert({
      user_id: n.seller_user_id, kind: "sale", title: `Approve sale: ${l.title}`,
      summary: `A buyer agreed to ${usd(quote.priceCents)}. You'd receive ${usd(quote.sellerNetCents)} after fees${quote.shippingPaidBy === "seller" ? " and shipping" : ""}.`,
      payload: { quote, listing_id: l.id }, negotiation_id: n.id, transaction_id: tx.id, mission_id: n.seller_mission_id, listing_id: l.id,
      expires_at: new Date(Date.now() + 80 * 60e3).toISOString(),
    });
    await notify({ userId: n.seller_user_id, priority: "action", title: `Approve selling ${l.title} for ${usd(quote.priceCents)}?`, body: `You'd net ${usd(quote.sellerNetCents)}.`, link: `/transactions/${tx.id}` });
    if (n.seller_mission_id) await db().from("missions").update({ status: "AWAITING_APPROVAL" }).eq("id", n.seller_mission_id).in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING"]);
  }
  await logActivity({ userId: n.buyer_user_id, agentId: n.buyer_agent_id, type: "transaction.created", title: `${buyerNeedsApproval ? "Approval required" : "Purchasing"}: ${l.title}`, detail: `${usd(quote.totalCents)} all-in, ${tx.reference}`, tone: buyerNeedsApproval ? "attention" : "positive", refs: { transaction_id: tx.id } });
  await logActivity({ userId: n.seller_user_id, agentId: n.seller_agent_id, type: "transaction.created", title: `${sellerNeedsApproval ? "Approval required" : "Sold"}: ${l.title} for ${usd(quote.priceCents)}`, detail: `You'll net ${usd(quote.sellerNetCents)}, ${tx.reference}`, tone: sellerNeedsApproval ? "attention" : "positive", refs: { transaction_id: tx.id } });

  if (!approvalsRequired.length) await advanceToPayment(tx.id);
  return tx.id;
}

async function advanceToPayment(txId: string) {
  const upd = await db().from("transactions").update({ status: "PENDING_PAYMENT" }).eq("id", txId).eq("status", "PENDING_AUTHORIZATION").select("id");
  if (upd.data?.length) await emit("payment.process", { transaction_id: txId }, { dedupeKey: `pay:${txId}` });
}

// ──────────────────────────────────────────────────────────────────────────
// Approvals
// ──────────────────────────────────────────────────────────────────────────

export async function decideApproval(approvalId: string, userId: string, decision: "approve" | "reject", response?: Record<string, unknown>) {
  const a = must(await db().from("approvals").select("*").eq("id", approvalId).single(), "approval");
  if (a.user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (a.status !== "pending") return { ok: false, code: "already_decided" };
  if (a.expires_at && new Date(a.expires_at) < new Date()) {
    await db().from("approvals").update({ status: "expired" }).eq("id", a.id);
    if (a.transaction_id) await cancelTransaction(a.transaction_id, "Approval window expired.");
    return { ok: false, code: "expired" };
  }
  const claim = await db().from("approvals").update({ status: decision === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString(), response: response ?? null }).eq("id", a.id).eq("status", "pending").select("id");
  if (!claim.data?.length) return { ok: false, code: "already_decided" };

  if (a.kind === "purchase" && a.transaction_id) {
    const tx = must(await db().from("transactions").select("*").eq("id", a.transaction_id).single(), "tx") as Transaction;
    if (decision === "reject") { await cancelTransaction(tx.id, "The buyer declined the purchase."); return { ok: true }; }
    if (!tx.spending_reservation_id) {
      const spend = must(await db().rpc("reserve_spend", { p_user: tx.buyer_user_id, p_amount: tx.total_cents, p_mission: tx.buyer_mission_id, p_negotiation: tx.negotiation_id, p_idempotency_key: `spend:${tx.negotiation_id}`, p_enforce_limits: false, p_ttl_minutes: 120 }), "spend") as { ok: boolean; code: string; reservation_id?: string };
      if (!spend.ok) { await cancelTransaction(tx.id, `Purchase ${LIMIT_REASON[spend.code] ?? spend.code}.`); return { ok: false, code: spend.code }; }
      await db().from("transactions").update({ spending_reservation_id: spend.reservation_id }).eq("id", tx.id);
      await db().from("spending_reservations").update({ transaction_id: tx.id }).eq("id", spend.reservation_id!);
    }
    if (tx.buyer_mission_id) await db().from("missions").update({ status: "EXECUTING" }).eq("id", tx.buyer_mission_id).eq("status", "AWAITING_APPROVAL");
    await logActivity({ userId, type: "approval.granted", title: `You approved ${tx.item_title}`, tone: "positive", refs: { transaction_id: tx.id } });
    await maybeProceed(tx.id);
    return { ok: true };
  }
  if (a.kind === "sale" && a.transaction_id) {
    const tx = must(await db().from("transactions").select("*").eq("id", a.transaction_id).single(), "tx") as Transaction;
    if (decision === "reject") { await cancelTransaction(tx.id, "The seller declined the sale."); return { ok: true }; }
    if (tx.seller_mission_id) await db().from("missions").update({ status: "EXECUTING" }).eq("id", tx.seller_mission_id).eq("status", "AWAITING_APPROVAL");
    await logActivity({ userId, type: "approval.granted", title: `You approved selling ${tx.item_title}`, tone: "positive", refs: { transaction_id: tx.id } });
    await maybeProceed(tx.id);
    return { ok: true };
  }
  if (a.kind === "payment_authentication" && a.transaction_id) {
    if (decision === "approve") await emit("payment.process", { transaction_id: a.transaction_id, retry: true }, { delayMs: 200 });
    else await cancelTransaction(a.transaction_id, "Payment was not completed.");
    return { ok: true };
  }
  return { ok: true };
}

async function maybeProceed(txId: string) {
  const { data: pending } = await db().from("approvals").select("id").eq("transaction_id", txId).in("kind", ["purchase", "sale"]).eq("status", "pending");
  if (!pending?.length) await advanceToPayment(txId);
}

// ──────────────────────────────────────────────────────────────────────────
// Payment
// ──────────────────────────────────────────────────────────────────────────

export async function processPayment(txId: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.status !== "PENDING_PAYMENT" && tx.status !== "PAYMENT_AUTHENTICATION_REQUIRED") return;
  const perms = must(await db().from("agent_permissions").select("default_payment_method_id").eq("user_id", tx.buyer_user_id).single(), "perms");
  let pm = perms.default_payment_method_id ? (await db().from("payment_methods").select("*").eq("id", perms.default_payment_method_id).eq("status", "active").maybeSingle()).data : null;
  if (!pm) pm = (await db().from("payment_methods").select("*").eq("user_id", tx.buyer_user_id).eq("status", "active").order("is_default", { ascending: false }).limit(1).maybeSingle()).data;
  if (!pm) {
    const exists = await db().from("approvals").select("id").eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending").maybeSingle();
    if (!exists.data) {
      await db().from("approvals").insert({ user_id: tx.buyer_user_id, kind: "payment_authentication", title: "Add a payment method to finish your purchase", summary: `${tx.item_title} is reserved for you. Connect a card or bank account, then approve.`, payload: { need: "payment_method" }, transaction_id: tx.id });
      await notify({ userId: tx.buyer_user_id, priority: "action", title: "Payment method needed", body: `Connect a payment method to complete ${tx.item_title}.`, link: "/wallet" });
    }
    return;
  }
  const provider = paymentProvider();
  const sellerAccount = (await db().from("payout_accounts").select("provider_account_ref").eq("user_id", tx.seller_user_id).eq("status", "active").order("is_default", { ascending: false }).limit(1).maybeSingle()).data;
  const prior = (await db().from("payments").select("*").eq("transaction_id", tx.id).order("created_at", { ascending: false }).limit(1).maybeSingle()).data;

  let result;
  if (prior && prior.status === "requires_authentication") {
    result = await provider.confirmAuthentication(prior.provider_ref, "approve");
  } else {
    result = await provider.charge({
      amountCents: tx.total_cents, applicationFeeCents: tx.platform_fee_cents, currency: "USD", idempotencyKey: `pay:${tx.id}:${prior ? "r" + Date.now() : "1"}`,
      paymentMethodRef: pm.provider_ref, customerRef: pm.provider_customer_ref, testBehavior: pm.test_behavior,
      destinationAccountRef: sellerAccount?.provider_account_ref?.startsWith("acct_") ? sellerAccount.provider_account_ref : null,
      description: `${tx.reference}, ${tx.item_title}`, metadata: { transaction_id: tx.id, reference: tx.reference },
    });
  }
  const paymentRow = {
    transaction_id: tx.id, user_id: tx.buyer_user_id, payment_method_id: pm.id, provider: provider.id, provider_ref: result.providerRef,
    amount_cents: tx.total_cents, application_fee_cents: tx.platform_fee_cents, is_sandbox: provider.sandbox,
    status: result.status === "succeeded" ? "succeeded" : result.status === "requires_action" ? "requires_authentication" : "failed",
    failure_reason: result.failureReason ?? null,
  };
  if (prior && prior.provider_ref === result.providerRef) await db().from("payments").update(paymentRow).eq("id", prior.id);
  else await db().from("payments").insert({ ...paymentRow, idempotency_key: `payrow:${tx.id}:${result.providerRef}` });

  if (result.status === "succeeded") return onPaymentSucceeded(tx);
  if (result.status === "requires_action") {
    await db().from("transactions").update({ status: "PAYMENT_AUTHENTICATION_REQUIRED" }).eq("id", tx.id).eq("status", "PENDING_PAYMENT");
    await db().from("approvals").insert({ user_id: tx.buyer_user_id, kind: "payment_authentication", title: "Verify your payment", summary: `Your bank needs you to confirm the ${usd(tx.total_cents)} payment for ${tx.item_title}.`, payload: { provider_ref: result.providerRef, client_secret: result.clientSecret ?? null }, transaction_id: tx.id });
    await notify({ userId: tx.buyer_user_id, priority: "action", title: "Payment verification needed", body: `Confirm the ${usd(tx.total_cents)} payment for ${tx.item_title}.`, link: `/transactions/${tx.id}` });
    return;
  }
  await notify({ userId: tx.buyer_user_id, priority: "action", title: "Payment failed", body: result.failureReason ?? "The payment could not be completed.", link: `/transactions/${tx.id}` });
  await cancelTransaction(tx.id, `Payment failed: ${result.failureReason ?? "declined"}`);
}

export async function onPaymentSucceeded(tx: Transaction) {
  const upd = await db().from("transactions").update({ status: "PAID", paid_at: new Date().toISOString() }).eq("id", tx.id).in("status", ["PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"]).select("id");
  if (!upd.data?.length) return;
  if (tx.spending_reservation_id) await db().rpc("settle_spend", { p_reservation: tx.spending_reservation_id, p_status: "captured", p_transaction: tx.id });
  if (tx.reservation_id) await db().rpc("commit_listing", { p_reservation: tx.reservation_id });
  await db().from("approvals").update({ status: "superseded" }).eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending");
  await db().from("transactions").update({ status: "AWAITING_FULFILLMENT" }).eq("id", tx.id).eq("status", "PAID");
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Purchase confirmed: ${tx.item_title}`, body: `${usd(tx.total_cents)} paid, ${tx.reference}`, link: `/transactions/${tx.id}` });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Sold: ${tx.item_title}`, body: `Payment received. You'll net ${usd(tx.seller_net_cents)}.`, link: `/transactions/${tx.id}` });
  for (const [u, a] of [[tx.buyer_user_id, tx.buyer_agent_id], [tx.seller_user_id, tx.seller_agent_id]] as const) {
    await logActivity({ userId: u, agentId: a, type: "payment.succeeded", title: "Payment processed successfully", detail: `${tx.reference}, ${tx.is_simulated ? "sandbox payment" : "live payment"}`, tone: "positive", refs: { transaction_id: tx.id } });
  }
  await emit("fulfillment.start", { transaction_id: tx.id }, { dedupeKey: `fulfill:${tx.id}` });
}

/** Sandbox / provider callback that the buyer completed 3-D Secure. */
export async function completeAuthentication(txId: string, userId: string, outcome: "approve" | "fail") {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.buyer_user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (tx.status !== "PAYMENT_AUTHENTICATION_REQUIRED") return;
  const prior = must(await db().from("payments").select("*").eq("transaction_id", tx.id).eq("status", "requires_authentication").order("created_at", { ascending: false }).limit(1).single(), "payment");
  const r = await paymentProvider().confirmAuthentication(prior.provider_ref, outcome);
  await db().from("payments").update({ status: r.status === "succeeded" ? "succeeded" : "failed", failure_reason: r.failureReason ?? null }).eq("id", prior.id);
  await db().from("approvals").update({ status: outcome === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString() }).eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending");
  if (r.status === "succeeded") return onPaymentSucceeded(tx);
  return cancelTransaction(tx.id, r.failureReason ?? "Payment authentication failed.");
}

// ──────────────────────────────────────────────────────────────────────────
// Fulfillment
// ──────────────────────────────────────────────────────────────────────────

const toAddr = (a: { name: string; line1: string; line2: string | null; city: string; region: string; postal_code: string; country: string; phone: string | null }): Address =>
  ({ name: a.name, line1: a.line1, line2: a.line2, city: a.city, region: a.region, postal_code: a.postal_code, country: a.country, phone: a.phone });

async function defaultAddress(userId: string, kinds: string[]) {
  for (const k of kinds) {
    const { data } = await db().from("user_addresses").select("*").eq("user_id", userId).eq("kind", k).order("is_default", { ascending: false }).limit(1).maybeSingle();
    if (data) return data;
  }
  return null;
}

export async function startFulfillment(txId: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.status !== "AWAITING_FULFILLMENT") return;
  const existing = (await db().from("shipments").select("id, status").eq("transaction_id", tx.id).maybeSingle()).data;
  if (existing && existing.status !== "pending") return;
  const l = must(await db().from("listings").select("*").eq("id", tx.listing_id).single(), "listing") as Listing;
  const cat = CATEGORY_BY_SLUG[l.category];

  if (tx.delivery_method === "pickup") {
    const spot = await defaultAddress(tx.seller_user_id, ["pickup"]);
    const code = String(randomInt(100000, 999999));
    const pickupAt = new Date(Date.now() + 864e5); pickupAt.setHours(18, 0, 0, 0);
    const location = spot
      ? { label: spot.label || "Seller's preferred meeting spot", line1: spot.line1, city: spot.city, region: spot.region, public: true }
      : { label: "Safe exchange zone", line1: `Police department lobby, ${l.city ?? "your city"}`, city: l.city, region: l.region, public: true };
    const row = { transaction_id: tx.id, method: "pickup", status: "pickup_scheduled", pickup_location: location, pickup_at: pickupAt.toISOString(),
      packaging_instructions: "Bring the item and any included accessories. Let the buyer inspect it before handing it over, then ask for their 6-digit code.", is_simulated: true,
      events: [{ at: new Date().toISOString(), status: "pickup_scheduled", detail: `Meet at ${location.label}` }] };
    if (existing) await db().from("shipments").update(row).eq("id", existing.id); else await db().from("shipments").insert(row);
    await db().from("transactions").update({ confirmation_code: code }).eq("id", tx.id);
    await notify({ userId: tx.buyer_user_id, priority: "important", title: `Pickup scheduled for ${tx.item_title}`, body: `${location.label}, ${pickupAt.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}. Your handover code is in the transaction.`, link: `/transactions/${tx.id}` });
    await notify({ userId: tx.seller_user_id, priority: "important", title: `Pickup scheduled: ${tx.item_title}`, body: `Meet the buyer at ${location.label}. Ask for their code at handover.`, link: `/transactions/${tx.id}` });
    await logActivity({ userId: tx.seller_user_id, type: "pickup.scheduled", title: `Pickup arranged for ${tx.item_title}`, detail: location.label, refs: { transaction_id: tx.id } });
    return;
  }

  const to = await defaultAddress(tx.buyer_user_id, ["shipping"]);
  const from = await defaultAddress(tx.seller_user_id, ["return", "shipping"]);
  const missing = !to ? { user: tx.buyer_user_id, what: "your shipping address" } : !from ? { user: tx.seller_user_id, what: "your ship-from address" } : null;
  if (missing) {
    if (!existing) await db().from("shipments").insert({ transaction_id: tx.id, method: "ship", status: "pending", is_simulated: true });
    await notify({ userId: missing.user, priority: "action", title: "Your agent needs an address", body: `Add ${missing.what} so your agent can generate the shipping label for ${tx.item_title}.`, link: `/settings?tab=delivery&resume=${tx.id}` });
    return;
  }
  const provider = shippingProvider();
  const parcel = { weightOz: l.weight_oz ?? cat?.defaultWeightOz ?? 48 };
  const rates = await provider.rates(toAddr(from!), toAddr(to!), parcel);
  const prefs = (await db().from("fulfillment_preferences").select("*").eq("user_id", tx.buyer_user_id).maybeSingle()).data;
  const preferred = rates.filter((r) => !prefs?.preferred_carriers?.length || prefs.preferred_carriers.includes(r.carrier));
  const pool = preferred.length ? preferred : rates;
  const rate = prefs?.delivery_speed === "express" ? pool.reduce((a, b) => (a.days <= b.days && a.rateCents <= b.rateCents * 1.6 ? a : b)) : pool[0];
  const label = await provider.buyLabel(rate, toAddr(from!), toAddr(to!), parcel, tx.price_cents >= 20000 ? tx.price_cents : undefined);
  const pickupWindow = provider.schedulePickup ? await provider.schedulePickup(label, toAddr(from!)) : null;
  const eta = new Date(Date.now() + rate.days * 864e5).toISOString().slice(0, 10);
  const shipmentRow = {
    transaction_id: tx.id, method: "ship", provider: provider.id, carrier: label.carrier, service: label.service, tracking_number: label.trackingNumber,
    tracking_url: label.trackingUrl, status: pickupWindow?.ok ? "pickup_scheduled" : "label_created", from_address: from, to_address: to,
    packaging_instructions: cat?.packaging ?? null, insured_cents: tx.price_cents >= 20000 ? tx.price_cents : null, eta, is_simulated: provider.sandbox,
    events: [{ at: new Date().toISOString(), status: "label_created", detail: `${label.carrier} ${label.service} label purchased (${usd(label.rateCents)})` },
      ...(pickupWindow?.ok ? [{ at: new Date().toISOString(), status: "pickup_scheduled", detail: `Carrier pickup ${pickupWindow.window}` }] : [])],
  };
  const shipment = existing
    ? must(await db().from("shipments").update(shipmentRow).eq("id", existing.id).select("id").single(), "shipment")
    : must(await db().from("shipments").insert(shipmentRow).select("id").single(), "shipment");
  await db().from("shipping_labels").insert({ shipment_id: shipment.id, provider: provider.id, provider_ref: label.providerRef, carrier: label.carrier, service: label.service, rate_cents: label.rateCents, tracking_number: label.trackingNumber, label_url: label.labelUrl ?? `/labels/${shipment.id}`, is_test: provider.sandbox });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Shipping label ready: ${tx.item_title}`, body: `${label.carrier} ${label.service}${pickupWindow?.ok ? `, pickup ${pickupWindow.window}` : ""}. Packaging instructions included.`, link: `/transactions/${tx.id}` });
  await notify({ userId: tx.buyer_user_id, priority: "info", title: `${tx.item_title} is being prepared`, body: `Tracking: ${label.carrier} ${label.trackingNumber}`, link: `/transactions/${tx.id}` });
  await logActivity({ userId: tx.seller_user_id, type: "shipment.created", title: `${tx.item_title} sold for ${usd(tx.price_cents)}`, detail: "Shipping label generated", tone: "positive", refs: { transaction_id: tx.id } });
  await logActivity({ userId: tx.buyer_user_id, type: "shipment.created", title: `Label created for ${tx.item_title}`, detail: `${label.carrier}, ETA ${eta}`, refs: { transaction_id: tx.id } });
  if (provider.sandbox) await emit("shipment.advance", { transaction_id: tx.id, to: "in_transit" }, { delayMs: serverEnv.sandboxShippingStepMs, dedupeKey: `ship:${tx.id}:in_transit` });
}

const NEXT: Record<string, { to: string; detail: string } | undefined> = {
  in_transit: { to: "out_for_delivery", detail: "Package is out for delivery" },
  out_for_delivery: { to: "delivered", detail: "Delivered" },
};

/** Tracking update — from the carrier webhook (live) or the sandbox simulator. */
export async function applyTracking(txId: string, status: string, detail?: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  const s = (await db().from("shipments").select("*").eq("transaction_id", txId).single()).data;
  if (!s || s.status === status || s.status === "delivered") return;
  const events = [...(s.events ?? []), { at: new Date().toISOString(), status, detail: detail ?? status.replace(/_/g, " ") }];
  await db().from("shipments").update({ status, events }).eq("id", s.id);
  if (status === "in_transit" && tx.status === "AWAITING_FULFILLMENT") {
    await db().from("transactions").update({ status: "SHIPPED", shipped_at: new Date().toISOString() }).eq("id", tx.id).eq("status", "AWAITING_FULFILLMENT");
    await notify({ userId: tx.buyer_user_id, priority: "info", title: `${tx.item_title} shipped`, body: `${s.carrier} ${s.tracking_number}`, link: `/transactions/${tx.id}`, groupKey: `ship:${tx.id}` });
  }
  if (status === "exception") {
    await notify({ userId: tx.buyer_user_id, priority: "important", title: `Delivery exception: ${tx.item_title}`, body: detail ?? "The carrier reported a problem. Your agent is monitoring it.", link: `/transactions/${tx.id}` });
  }
  if (status === "delivered") return markDelivered(tx.id);
  if (s.is_simulated && NEXT[status]) await emit("shipment.advance", { transaction_id: tx.id, to: NEXT[status]!.to }, { delayMs: serverEnv.sandboxShippingStepMs, dedupeKey: `ship:${tx.id}:${NEXT[status]!.to}` });
}

async function markDelivered(txId: string) {
  const upd = await db().from("transactions").update({ status: "DELIVERED", delivered_at: new Date().toISOString() }).eq("id", txId).in("status", ["SHIPPED", "AWAITING_FULFILLMENT"]).select("*");
  const tx = upd.data?.[0] as Transaction | undefined;
  if (!tx) return;
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Delivered: ${tx.item_title}`, body: "Inspect it now — report any issue before the inspection window closes.", link: `/transactions/${tx.id}` });
  await notify({ userId: tx.seller_user_id, priority: "info", title: `${tx.item_title} was delivered`, body: "Your payout releases after the buyer's inspection window.", link: `/transactions/${tx.id}` });
  await emit("transaction.complete", { transaction_id: tx.id }, { delayMs: serverEnv.inspectionWindowMs, dedupeKey: `complete:${tx.id}` });
}

export async function confirmHandover(txId: string, userId: string, code: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.seller_user_id !== userId) throw Object.assign(new Error("Only the seller confirms handover"), { status: 403 });
  if (tx.delivery_method !== "pickup" || tx.status !== "AWAITING_FULFILLMENT") return { ok: false, code: "not_pickup" };
  if (!tx.confirmation_code || tx.confirmation_code !== code.trim()) return { ok: false, code: "wrong_code" };
  const s = (await db().from("shipments").select("*").eq("transaction_id", txId).single()).data!;
  await db().from("shipments").update({ status: "handed_over", events: [...(s.events ?? []), { at: new Date().toISOString(), status: "handed_over", detail: "Handover confirmed with buyer code" }] }).eq("id", s.id);
  await markDelivered(tx.id);
  return { ok: true };
}

// ──────────────────────────────────────────────────────────────────────────
// Completion, cancellation, returns, disputes
// ──────────────────────────────────────────────────────────────────────────

export async function completeTransaction(txId: string) {
  const open = await db().from("disputes").select("id").eq("transaction_id", txId).in("status", ["open", "awaiting_response", "under_review"]).maybeSingle();
  if (open.data) return;
  const upd = await db().from("transactions").update({ status: "COMPLETED", completed_at: new Date().toISOString() }).eq("id", txId).eq("status", "DELIVERED").select("*");
  const tx = upd.data?.[0] as Transaction | undefined;
  if (!tx) return;
  void recordSignal(tx.buyer_user_id, "purchase", { listingId: tx.listing_id });
  const account = (await db().from("payout_accounts").select("*").eq("user_id", tx.seller_user_id).eq("status", "active").order("is_default", { ascending: false }).limit(1).maybeSingle()).data;
  const provider = paymentProvider();
  if (account) {
    const po = await provider.payout({ amountCents: tx.seller_net_cents, accountRef: account.provider_account_ref, idempotencyKey: `payout:${tx.id}`, transferGroup: tx.reference });
    await db().from("payouts").insert({ transaction_id: tx.id, user_id: tx.seller_user_id, payout_account_id: account.id, provider: provider.id, provider_ref: po.providerRef, amount_cents: tx.seller_net_cents, status: po.status, is_sandbox: provider.sandbox, available_at: new Date().toISOString() });
  } else {
    await db().from("payouts").insert({ transaction_id: tx.id, user_id: tx.seller_user_id, provider: provider.id, amount_cents: tx.seller_net_cents, status: "held", is_sandbox: provider.sandbox });
    await notify({ userId: tx.seller_user_id, priority: "action", title: "Connect a payout account", body: `${usd(tx.seller_net_cents)} from ${tx.item_title} is waiting for you.`, link: "/wallet" });
  }
  const l = (await db().from("listings").select("product_key, category, condition, region").eq("id", tx.listing_id).single()).data;
  if (l?.product_key) await recordObservation({ productKey: l.product_key, category: l.category, title: tx.item_title, priceCents: tx.price_cents, condition: l.condition, region: l.region, source: "platform_sale" });
  for (const m of [tx.buyer_mission_id, tx.seller_mission_id]) if (m) await db().from("missions").update({ status: "COMPLETED", completed_at: new Date().toISOString(), result: { transaction_id: tx.id, price_cents: tx.price_cents } }).eq("id", m).in("status", ["EXECUTING", "AWAITING_APPROVAL", "NEGOTIATING", "SEARCHING", "ACTIVE"]);
  if (tx.buyer_mission_id) await db().from("buying_intents").update({ status: "fulfilled" }).eq("mission_id", tx.buyer_mission_id).eq("status", "active");
  for (const a of [tx.buyer_agent_id, tx.seller_agent_id]) if (a) {
    const { data } = await db().from("agents").select("completed_transactions").eq("id", a).single();
    await db().from("agents").update({ completed_transactions: (data?.completed_transactions ?? 0) + 1 }).eq("id", a);
  }
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Transaction complete: ${tx.item_title}`, body: "How did it go? Leave a quick review.", link: `/transactions/${tx.id}` });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Payout ${account ? "sent" : "pending"}: ${usd(tx.seller_net_cents)}`, body: `${tx.item_title}, ${tx.reference}`, link: `/transactions/${tx.id}` });
  await logActivity({ userId: tx.buyer_user_id, agentId: tx.buyer_agent_id, type: "transaction.completed", title: `Completed: ${tx.item_title}`, tone: "positive", refs: { transaction_id: tx.id } });
  await logActivity({ userId: tx.seller_user_id, agentId: tx.seller_agent_id, type: "transaction.completed", title: `Payout ${account ? "sent" : "held"}: ${usd(tx.seller_net_cents)}`, detail: tx.item_title, tone: "positive", refs: { transaction_id: tx.id } });
  // Upgrade missions: a completed purchase may unlock the paired sale.
  await emit("upgrade.evaluate", { transaction_id: tx.id }, { dedupeKey: `upg:${tx.id}` });
}

export async function cancelTransaction(txId: string, reason: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  const upd = await db().from("transactions").update({ status: "CANCELED", status_reason: reason, canceled_at: new Date().toISOString() }).eq("id", txId).in("status", ["PENDING_AUTHORIZATION", "PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"]).select("id");
  if (!upd.data?.length) return false;
  if (tx.spending_reservation_id) await db().rpc("settle_spend", { p_reservation: tx.spending_reservation_id, p_status: "released" });
  if (tx.reservation_id) await db().rpc("release_listing", { p_reservation: tx.reservation_id, p_reason: "released" });
  await db().from("approvals").update({ status: "superseded" }).eq("transaction_id", txId).eq("status", "pending");
  if (tx.negotiation_id) await db().from("negotiations").update({ status: "CANCELED", status_reason: reason }).eq("id", tx.negotiation_id).eq("status", "ACCEPTED");
  if (tx.seller_mission_id) await db().from("missions").update({ status: "ACTIVE" }).eq("id", tx.seller_mission_id).in("status", ["AWAITING_APPROVAL", "EXECUTING"]);
  if (tx.buyer_mission_id) await db().from("missions").update({ status: "SEARCHING" }).eq("id", tx.buyer_mission_id).in("status", ["AWAITING_APPROVAL", "EXECUTING"]);
  for (const u of [tx.buyer_user_id, tx.seller_user_id]) {
    await logActivity({ userId: u, type: "transaction.canceled", title: `Canceled: ${tx.item_title}`, detail: reason, tone: "negative", refs: { transaction_id: tx.id } });
    await notify({ userId: u, priority: "important", title: `Transaction canceled: ${tx.item_title}`, body: reason, link: `/transactions/${tx.id}` });
  }
  await resumeBuyerMission(tx.buyer_mission_id);
  return true;
}

export async function requestReturn(txId: string, userId: string, reason: string, details?: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.buyer_user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (!["DELIVERED", "COMPLETED"].includes(tx.status)) return { ok: false, code: "not_eligible" };
  if (tx.completed_at && Date.now() - new Date(tx.completed_at).getTime() > 14 * 864e5) return { ok: false, code: "window_closed" };
  const ret = must(await db().from("returns").insert({ transaction_id: tx.id, requested_by: userId, reason, details: details ?? null, status: "requested" }).select("*").single(), "return");
  // "Not as described" with seller auto-approval: the platform issues a return label immediately; other cases go to the seller.
  await notify({ userId: tx.seller_user_id, priority: "action", title: `Return requested: ${tx.item_title}`, body: reason, link: `/transactions/${tx.id}` });
  await logActivity({ userId, type: "return.requested", title: `Return requested for ${tx.item_title}`, detail: reason, refs: { transaction_id: tx.id } });
  return { ok: true, returnId: ret.id };
}

export async function approveReturn(returnId: string, sellerId: string) {
  const r = must(await db().from("returns").select("*, transactions(*)").eq("id", returnId).single(), "return");
  const tx = r.transactions as Transaction;
  if (tx.seller_user_id !== sellerId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (r.status !== "requested") return { ok: false };
  const s = (await db().from("shipments").select("*").eq("transaction_id", tx.id).single()).data;
  let labelId: string | null = null;
  if (s && s.method === "ship" && s.to_address && s.from_address) {
    const provider = shippingProvider();
    const parcel = { weightOz: 48 };
    const rates = await provider.rates(s.to_address, s.from_address, parcel);
    const label = await provider.buyLabel(rates[0], s.to_address, s.from_address, parcel);
    labelId = must(await db().from("shipping_labels").insert({ shipment_id: s.id, kind: "return", provider: provider.id, provider_ref: label.providerRef, carrier: label.carrier, service: label.service, rate_cents: label.rateCents, tracking_number: label.trackingNumber, label_url: label.labelUrl ?? `/labels/${s.id}?kind=return`, is_test: provider.sandbox }).select("id").single(), "label").id;
  }
  await db().from("returns").update({ status: labelId ? "label_issued" : "approved", return_label_id: labelId }).eq("id", returnId);
  await notify({ userId: tx.buyer_user_id, priority: "important", title: "Return approved", body: labelId ? "Your prepaid return label is ready." : "Arrange the return with the seller.", link: `/transactions/${tx.id}` });
  return { ok: true };
}

export async function refundReturn(returnId: string, sellerOrAdminId: string, isAdmin = false) {
  const r = must(await db().from("returns").select("*, transactions(*)").eq("id", returnId).single(), "return");
  const tx = r.transactions as Transaction;
  if (!isAdmin && tx.seller_user_id !== sellerOrAdminId) throw Object.assign(new Error("forbidden"), { status: 403 });
  const pay = (await db().from("payments").select("*").eq("transaction_id", tx.id).eq("status", "succeeded").maybeSingle()).data;
  if (!pay) return { ok: false };
  const refund = await paymentProvider().refund(pay.provider_ref, tx.total_cents, `refund:${tx.id}`);
  if (!refund.ok) return { ok: false };
  await db().from("payments").update({ status: "refunded" }).eq("id", pay.id);
  await db().from("returns").update({ status: "refunded", refund_cents: tx.total_cents }).eq("id", returnId);
  await db().from("transactions").update({ status: "REFUNDED", status_reason: `Refunded: ${r.reason}` }).eq("id", tx.id);
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Refunded ${usd(tx.total_cents)}`, body: tx.item_title, link: `/transactions/${tx.id}` });
  return { ok: true };
}

export async function openDispute(txId: string, userId: string, reason: string, details: string, evidence: { kind: string; text?: string; url?: string }[]) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.buyer_user_id !== userId && tx.seller_user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (!["PAID", "AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "COMPLETED"].includes(tx.status)) return { ok: false, code: "not_eligible" };
  const prior = tx.status;
  await db().from("transactions").update({ status: "DISPUTED", status_reason: reason }).eq("id", tx.id);
  const d = must(await db().from("disputes").insert({ transaction_id: tx.id, opened_by: userId, reason, details, evidence: [{ kind: "system", text: `Transaction status before dispute: ${prior}` }, ...evidence] }).select("id").single(), "dispute");
  const other = userId === tx.buyer_user_id ? tx.seller_user_id : tx.buyer_user_id;
  await notify({ userId: other, priority: "action", title: `Dispute opened: ${tx.item_title}`, body: "Add your side and any evidence. A marketplace specialist reviews every dispute.", link: `/transactions/${tx.id}` });
  await notify({ userId, priority: "important", title: "Dispute submitted", body: "A human specialist will review the evidence — no automated final decisions.", link: `/transactions/${tx.id}` });
  return { ok: true, disputeId: d.id };
}

export async function resolveDispute(disputeId: string, adminId: string, outcome: "resolved_buyer" | "resolved_seller", resolution: string) {
  const d = must(await db().from("disputes").select("*, transactions(*)").eq("id", disputeId).single(), "dispute");
  const tx = d.transactions as Transaction;
  await db().from("disputes").update({ status: outcome, resolution, resolved_at: new Date().toISOString(), assigned_admin: adminId }).eq("id", disputeId);
  if (outcome === "resolved_buyer") {
    const pay = (await db().from("payments").select("*").eq("transaction_id", tx.id).eq("status", "succeeded").maybeSingle()).data;
    if (pay) { await paymentProvider().refund(pay.provider_ref, tx.total_cents, `dispute:${tx.id}`); await db().from("payments").update({ status: "refunded" }).eq("id", pay.id); }
    await db().from("transactions").update({ status: "REFUNDED", status_reason: resolution }).eq("id", tx.id);
  } else {
    // Seller prevails: release the payout exactly once.
    const { data: paid } = await db().from("payouts").select("id").eq("transaction_id", tx.id).limit(1);
    if (paid?.length) await db().from("transactions").update({ status: "COMPLETED", status_reason: resolution }).eq("id", tx.id);
    else {
      await db().from("transactions").update({ status: "DELIVERED", status_reason: resolution, delivered_at: tx.delivered_at ?? new Date().toISOString() }).eq("id", tx.id);
      await completeTransaction(tx.id);
    }
  }
  await db().from("admin_audit").insert({ admin_user_id: adminId, action: "dispute.resolve", target_type: "dispute", target_id: disputeId, detail: { outcome, resolution } });
  for (const u of [tx.buyer_user_id, tx.seller_user_id]) await notify({ userId: u, priority: "important", title: `Dispute resolved: ${tx.item_title}`, body: resolution, link: `/transactions/${tx.id}` });
}

/** Buyer confirms the item is as described — completes before the inspection window ends. */
export async function confirmReceipt(txId: string, userId: string) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  if (tx.buyer_user_id !== userId) throw Object.assign(new Error("Only the buyer can confirm receipt"), { status: 403 });
  if (tx.status !== "DELIVERED") return { ok: false, code: "not_delivered" };
  await logActivity({ userId, type: "transaction.confirmed", title: `You confirmed ${tx.item_title} is as described`, tone: "positive", refs: { transaction_id: tx.id } });
  await completeTransaction(tx.id);
  return { ok: true };
}

export async function leaveReview(txId: string, userId: string, r: { rating: number; accuracy?: number | null; comment?: string | null }) {
  const tx = must(await db().from("transactions").select("*").eq("id", txId).single(), "tx") as Transaction;
  const role = tx.buyer_user_id === userId ? "buyer" : tx.seller_user_id === userId ? "seller" : null;
  if (!role) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (!["COMPLETED", "REFUNDED"].includes(tx.status)) return { ok: false, code: "not_completed" };
  const reviewee = role === "buyer" ? tx.seller_user_id : tx.buyer_user_id;
  const { error } = await db().from("reviews").insert({ transaction_id: tx.id, reviewer_user_id: userId, reviewee_user_id: reviewee, role, rating: r.rating, accuracy_rating: r.accuracy ?? null, comment: r.comment ?? null });
  if (error) return { ok: false, code: error.code === "23505" ? "already_reviewed" : "failed" };
  const { data: all } = await db().from("reviews").select("rating").eq("reviewee_user_id", reviewee);
  const avg = (all ?? []).reduce((s, x) => s + x.rating, 0) / Math.max(1, all?.length ?? 1);
  await db().from("agents").update({ reputation_score: Number(avg.toFixed(2)) }).eq("user_id", reviewee).eq("kind", "platform");
  return { ok: true };
}
