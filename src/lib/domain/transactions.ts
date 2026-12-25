import "server-only";
import { randomInt } from "node:crypto";
import { db, must } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { feeFor } from "./plans";
import { ledger } from "./ledger";
import { CATEGORY_BY_SLUG } from "@/lib/catalog";
import { parcelFor } from "@/lib/shipping/parcel";
import { log } from "@/lib/log";
import { usd } from "@/lib/money";
import { emit } from "./events";
import { logActivity, notify } from "./activity";
import { bindingOfferOut } from "./outside";
import { insuranceCost, quoteDeal, returnFault, returnRefund, shippingCharge, splitShipping } from "./fees";
import { recordObservation } from "./pricing";
import { effectiveAutonomy, limitCrossed, resumeBuyerMission } from "./negotiation/engine";
import { OPEN_NEGOTIATION } from "./states";
import { shippingAvailable, shippingProvider } from "@/lib/shipping/provider";
import type { Rate } from "@/lib/shipping/provider";
import { affordableRate, buyerPrefs, dealQuote, defaultAddress, insuredFor, quoteShipping, sellerOwes, sellerPrepays, shipFrom, shipTo, toAddr, withholdFrom } from "./shipping";
import { paymentProvider, type ChargeResult } from "@/lib/payments/provider";
import type { Agent, Listing, ListingPrivate, Mission, Negotiation, Permissions, Transaction } from "./types";
import { recordSignal } from "@/lib/recs/engine";

// ──────────────────────────────────────────────────────────────────────────
// Authorization (deterministic — no model involvement)
// ──────────────────────────────────────────────────────────────────────────

export type PurchaseDecision = { mode: "autonomous" } | { mode: "approval"; reason: string } | { mode: "blocked"; reason: string };

export function evaluatePurchase(input: {
  autonomy: "scout" | "negotiate" | "autonomous"; perms: Permissions; category: string; totalCents: number; shippingCents: number; sellerReputation?: number;
  /** Another marketplace where this mission already has an offer that binds if the seller accepts. */
  offerOutOn?: string | null;
}): PurchaseDecision {
  const { perms } = input;
  if (perms.purchasing_paused_until && new Date(perms.purchasing_paused_until) > new Date()) return { mode: "blocked", reason: "Purchasing is paused" };
  if (perms.restricted_categories.includes(input.category)) return { mode: "blocked", reason: `${input.category} is a restricted category` };
  if (input.autonomy !== "autonomous") return { mode: "approval", reason: "Your agent is set to negotiate and ask before buying" };
  if (!perms.auto_purchase_enabled) return { mode: "approval", reason: "Automatic purchases are turned off" };
  if (input.offerOutOn) return { mode: "approval", reason: `You also have an offer out on ${input.offerOutOn}, so this could be a second one` };
  if (perms.auto_purchase_categories.length && !perms.auto_purchase_categories.includes(input.category)) return { mode: "approval", reason: `Automatic purchases aren't enabled for ${input.category}` };
  if (perms.min_seller_reputation > 0 && input.sellerReputation !== undefined && input.sellerReputation < Number(perms.min_seller_reputation)) return { mode: "approval", reason: `This seller is rated ${input.sellerReputation.toFixed(1)}, below your ${Number(perms.min_seller_reputation).toFixed(1)} minimum` };
  if (input.totalCents > perms.max_per_transaction_cents) return { mode: "approval", reason: `Total ${usd(input.totalCents)} is above your ${usd(perms.max_per_transaction_cents)} per-purchase limit` };
  if (perms.approval_threshold_cents > 0 && input.totalCents >= perms.approval_threshold_cents) return { mode: "approval", reason: `Purchases over ${usd(perms.approval_threshold_cents)} need your approval` };
  if (input.shippingCents > perms.max_shipping_cents) return { mode: "approval", reason: `Shipping ${usd(input.shippingCents)} exceeds your ${usd(perms.max_shipping_cents)} shipping limit` };
  return { mode: "autonomous" };
}

export function evaluateSale(input: {
  autonomy: "scout" | "negotiate" | "autonomous"; autoSaleEnabled: boolean; listingAutoSell: boolean;
  /** What the seller would actually receive, and the least they said they'd accept. */
  netCents: number; minNetCents: number | null; comparableOffers?: number; comparableNeedsApproval?: boolean;
}): { mode: "autonomous" } | { mode: "approval"; reason: string } {
  if (input.minNetCents !== null && input.netCents < input.minNetCents) return { mode: "approval", reason: "You'd receive less than your minimum" };
  if (input.comparableNeedsApproval && (input.comparableOffers ?? 0) > 0) return { mode: "approval", reason: `${input.comparableOffers} other ${input.comparableOffers === 1 ? "buyer is" : "buyers are"} offering about the same, and you asked to choose` };
  if (input.listingAutoSell) return { mode: "autonomous" };
  if (input.autonomy === "autonomous" && input.autoSaleEnabled) return { mode: "autonomous" };
  return { mode: "approval", reason: "You asked to approve sales for this listing" };
}

export const LIMIT_REASON: Record<string, string> = {
  per_transaction_limit: "exceeds your per-purchase limit",
  daily_limit: "would exceed your daily spending limit",
  weekly_limit: "would exceed your weekly spending limit",
  monthly_limit: "would exceed your monthly spending limit",
  outstanding_limit: "would exceed the most you allow in open purchases at once",
  mission_budget_exceeded: "would exceed this mission's budget",
  purchasing_paused: "came while purchasing is paused",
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
  const lp = (await db().from("listing_private").select("*").eq("listing_id", l.id).maybeSingle()).data as ListingPrivate | null;
  const payer = n.shipping_payer ?? l.shipping_payer;
  const feeRate = await feeFor(n.seller_user_id, { pickup: n.delivery_method === "pickup" });
  const buyerProfile = (await db().from("profiles").select("region, postal_code").eq("id", n.buyer_user_id).single()).data;

  // A real carrier price, asked for now. Both sides' limits are then checked against it.
  const shipQuote = n.delivery_method === "ship" && shippingAvailable() ? await dealQuote(l, n.buyer_user_id) : null;
  const shipping = shipQuote?.cents ?? 0;
  const quote = quoteDeal({ priceCents: n.agreed_cents, shippingCents: shipping, shippingPaidBy: payer, buyerRegion: buyerProfile?.region, fee: feeRate });

  const abort = async (reason: string) => {
    await db().from("negotiations").update({ status: "CANCELED", status_reason: reason }).eq("id", n.id).eq("status", "ACCEPTED");
    await db().from("negotiation_messages").insert({ negotiation_id: n.id, sender_agent_id: n.buyer_agent_id, recipient_agent_id: n.seller_agent_id, side: "system", type: "system", body: reason });
    for (const u of [n.buyer_user_id, n.seller_user_id]) await logActivity({ userId: u, type: "transaction.aborted", title: `Deal for ${l.title} could not proceed`, detail: reason, tone: "negative", refs: { negotiation_id: n.id } });
    await db().from("missions").update({ status: "SEARCHING" }).eq("id", n.buyer_mission_id ?? "00000000-0000-0000-0000-000000000000").in("status", ["EXECUTING", "AWAITING_APPROVAL"]);
    await resumeBuyerMission(n.buyer_mission_id);
    return null;
  };

  if (n.delivery_method === "ship" && !shipQuote) return abort("No carrier can ship this right now.");
  // 0. No agreement goes further if it's past what either person allows today, whoever or whatever agreed to it.
  const crossed = await limitCrossed(n, l, n.agreed_cents);
  if (crossed) {
    log.error("deal stopped at a limit", { negotiation: n.id, side: crossed });
    return abort("The price no longer fits what one side allows.");
  }

  // 1. Mission lock: one deal per buying mission, even with parallel negotiations.
  if (buyerMission) {
    const lock = await db().from("missions").update({ status: "EXECUTING" }).eq("id", buyerMission.id).in("status", ["ACTIVE", "SEARCHING", "NEGOTIATING"]).select("id");
    if (!lock.data?.length) return abort("The buyer's agent already secured another item for this mission.");
  }
  // 2. Inventory lock: atomic, prevents double-selling.
  const res = must(await db().rpc("reserve_listing", { p_listing: l.id, p_negotiation: n.id, p_buyer: n.buyer_user_id, p_ttl_minutes: 90 }), "reserve") as { ok: boolean; code?: string; reservation_id?: string };
  if (!res.ok) return abort(res.code === "already_reserved" || res.code === "listing_unavailable" ? "The item was just reserved by another buyer." : `Reservation failed (${res.code}).`);

  // It's spoken for, so it comes down from other marketplaces right away.
  await emit("postings.sync", { listing_id: l.id }, { dedupeKey: `postings:${l.id}:${res.reservation_id}` });

  // Buyers offering within 3% of this deal, counted before their negotiations close.
  const { data: near } = await db().from("negotiations").select("id").eq("listing_id", l.id).neq("id", n.id).in("status", OPEN_NEGOTIATION).gte("last_buyer_cents", Math.floor(n.agreed_cents * 0.97));

  // 3. Close competing negotiations on both sides.
  const competing = await db().from("negotiations").select("id, buyer_user_id, buyer_mission_id").or(`listing_id.eq.${l.id}${buyerMission ? `,buyer_mission_id.eq.${buyerMission.id}` : ""}`).neq("id", n.id).in("status", OPEN_NEGOTIATION);
  for (const c of competing.data ?? []) {
    await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: "Counterparty committed elsewhere", turn: null }).eq("id", c.id).in("status", OPEN_NEGOTIATION);
    await db().from("negotiation_messages").insert({ negotiation_id: c.id, sender_agent_id: n.buyer_agent_id, recipient_agent_id: n.seller_agent_id, side: "system", type: "withdrawal", body: "This negotiation closed because the other party committed to a different deal." });
    if (c.buyer_mission_id && c.buyer_mission_id !== buyerMission?.id) await resumeBuyerMission(c.buyer_mission_id);
  }

  // 4. Authorization (both sides), then spending reservation.
  const buyerDecision = evaluatePurchase({ autonomy: effectiveAutonomy(buyerAgent, buyerMission), perms: buyerPerms, category: l.category, totalCents: quote.totalCents, shippingCents: splitShipping(shipping, payer).buyer, sellerReputation: Number(sellerAgent.reputation_score), offerOutOn: await bindingOfferOut(n.buyer_mission_id) });
  if (buyerDecision.mode === "blocked") {
    await db().rpc("release_listing", { p_reservation: res.reservation_id, p_reason: "released" });
    return abort(`Purchase blocked: ${buyerDecision.reason}.`);
  }
  const sellerMission = n.seller_mission_id ? ((await db().from("missions").select("*").eq("id", n.seller_mission_id).single()).data as Mission) : null;
  const saleDecision = evaluateSale({ autonomy: effectiveAutonomy(sellerAgent, sellerMission), autoSaleEnabled: sellerPerms.auto_sale_enabled, listingAutoSell: !!lp?.auto_sell,
    netCents: lp?.min_net_cents ? quote.sellerNetCents : quote.priceCents, minNetCents: lp?.min_net_cents ?? lp?.min_price_cents ?? null, comparableOffers: near?.length ?? 0, comparableNeedsApproval: !!lp?.comparable_requires_approval });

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
    delivery_method: n.delivery_method ?? "ship", terms: { ...(n.agreed_terms ?? {}), shipping_paid_by: payer, ...(shipQuote ? { shipping_service: { carrier: shipQuote.rate.carrier, service: shipQuote.rate.service } } : {}), fee_rate: feeRate, handling_days: l.handling_days, accepts_returns: l.accepts_returns },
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
      summary: `A buyer agreed to ${usd(quote.priceCents)}. You'd receive ${usd(quote.sellerNetCents)} after fees${quote.shippingPaidBy === "seller" ? " and shipping" : quote.shippingPaidBy === "split" ? " and your half of shipping" : ""}. ${saleDecision.mode === "approval" ? saleDecision.reason : ""}.`,
      payload: { quote, listing_id: l.id, reason: saleDecision.mode === "approval" ? saleDecision.reason : "" }, negotiation_id: n.id, transaction_id: tx.id, mission_id: n.seller_mission_id, listing_id: l.id,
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

interface PaymentRow { id: string; transaction_id: string; payment_method_id: string | null; provider: string; provider_ref: string | null; charge_ref: string | null; amount_cents: number; status: string; attempt: number; idempotency_key: string; refunded_cents: number }
const loadTx = async (id: string) => must(await db().from("transactions").select("*").eq("id", id).single(), "tx") as Transaction;
const latestPayment = async (txId: string) => (await db().from("payments").select("*").eq("transaction_id", txId).order("attempt", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle()).data as PaymentRow | null;

/**
 * Charges the buyer. The payment row is written before the provider is called and its key never changes for an attempt,
 * so a crash, a retry or a duplicate event reuses the same charge instead of making a second one.
 */
export async function processPayment(txId: string) {
  const tx = await loadTx(txId);
  if (tx.status !== "PENDING_PAYMENT" && tx.status !== "PAYMENT_AUTHENTICATION_REQUIRED") return;
  const provider = paymentProvider();
  let pay = await latestPayment(tx.id);
  if (pay?.status === "succeeded") return onPaymentSucceeded(tx);
  if (pay?.status === "processing") return; // the provider's webhook decides

  if (pay?.status === "requires_authentication") return applyPayment(tx, pay, await provider.confirmAuthentication(pay.provider_ref!, "approve"));

  if (!pay || pay.status === "failed" || pay.status === "canceled") {
    if (tx.delivery_method === "ship" && !(await deliveryReady(tx))) return;
    const { data: perms } = await db().from("agent_permissions").select("default_payment_method_id").eq("user_id", tx.buyer_user_id).single();
    const usable = () => db().from("payment_methods").select("id").eq("user_id", tx.buyer_user_id).eq("status", "active").eq("provider", provider.id);
    const pm = (perms?.default_payment_method_id ? (await usable().eq("id", perms.default_payment_method_id).maybeSingle()).data : null) ?? (await usable().order("is_default", { ascending: false }).limit(1).maybeSingle()).data;
    if (!pm) return askForPaymentMethod(tx);
    const attempt = (pay?.attempt ?? 0) + 1;
    const ins = await db().from("payments").insert({
      transaction_id: tx.id, user_id: tx.buyer_user_id, payment_method_id: pm.id, provider: provider.id, amount_cents: tx.total_cents, application_fee_cents: tx.platform_fee_cents,
      is_sandbox: provider.sandbox, status: "created", attempt, idempotency_key: `pay:${tx.id}:${attempt}`,
    }).select("*").maybeSingle();
    if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
    pay = (ins.data as PaymentRow | null) ?? (await latestPayment(tx.id))!;
  }
  const { data: pm } = await db().from("payment_methods").select("provider_ref, provider_customer_ref, test_behavior").eq("id", pay.payment_method_id!).single();
  const result = await provider.charge({
    amountCents: pay.amount_cents, currency: "USD", idempotencyKey: pay.idempotency_key, paymentMethodRef: pm!.provider_ref, customerRef: pm!.provider_customer_ref, testBehavior: pm!.test_behavior,
    transferGroup: tx.reference, description: `${tx.reference}, ${tx.item_title}`, metadata: { transaction_id: tx.id, reference: tx.reference },
  });
  return applyPayment(tx, pay, result);
}

/**
 * Settles where it's going before any money moves, so shipping can't cost more than the buyer is about to pay. The
 * address is kept with the order: changing it in Settings later doesn't redirect a parcel that's already paid for.
 */
async function deliveryReady(tx: Transaction) {
  const { data: kept } = await db().from("shipments").select("to_address").eq("transaction_id", tx.id).maybeSingle();
  if (kept?.to_address) return true;
  const [to, from] = await Promise.all([shipTo(tx.buyer_user_id), shipFrom(tx.seller_user_id)]);
  if (!to) {
    await notify({ userId: tx.buyer_user_id, priority: "action", title: "Where should it go?", body: `Add your delivery address to finish buying ${tx.item_title}. You haven't been charged.`, link: `/settings?tab=addresses&resume=${tx.id}`, groupKey: `addr:${tx.id}` });
    return false;
  }
  const l = must(await db().from("listings").select("*").eq("id", tx.listing_id).single(), "listing") as Listing;
  const q = await quoteShipping(from ? toAddr(from) : { postal_code: l.postal_code ?? "10001" }, toAddr(to), parcelFor(l), { valueCents: l.price_cents, prefs: await buyerPrefs(tx.buyer_user_id) });
  if (!q || q.cents > tx.shipping_cents) {
    await cancelTransaction(tx.id, q ? `Shipping to this address costs ${usd(q.cents)}, not the ${usd(tx.shipping_cents)} in the deal. Nothing was charged.` : "No carrier can deliver this to that address. Nothing was charged.");
    return false;
  }
  must(await db().from("shipments").upsert({ transaction_id: tx.id, method: "ship", status: "pending", to_address: to, from_address: from, is_simulated: shippingProvider().sandbox }, { onConflict: "transaction_id" }), "shipment");
  return true;
}

async function askForPaymentMethod(tx: Transaction) {
  const exists = await db().from("approvals").select("id").eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending").limit(1).maybeSingle();
  if (exists.data) return;
  await db().from("approvals").insert({ user_id: tx.buyer_user_id, kind: "payment_authentication", title: "Add a payment method to finish your purchase", summary: `${tx.item_title} is reserved for you. Connect a card or bank account, then approve.`, payload: { need: "payment_method" }, transaction_id: tx.id });
  await notify({ userId: tx.buyer_user_id, priority: "action", title: "Payment method needed", body: `Connect a payment method to complete ${tx.item_title}.`, link: "/wallet" });
}

/** Records what the provider said and moves the transaction on. Shared by the worker, 3-D Secure and Stripe's webhook. */
export async function applyPayment(tx: Transaction, pay: Pick<PaymentRow, "id" | "attempt">, result: ChargeResult) {
  const status = result.status === "succeeded" ? "succeeded" : result.status === "processing" ? "processing" : result.status === "requires_action" ? "requires_authentication" : "failed";
  await db().from("payments").update({ status, provider_ref: result.providerRef || null, ...(result.chargeRef ? { charge_ref: result.chargeRef } : {}), failure_reason: result.failureReason ?? null }).eq("id", pay.id).not("status", "in", "(succeeded,refunded)");
  if (status === "succeeded") return onPaymentSucceeded(tx);
  if (status === "processing") return notify({ userId: tx.buyer_user_id, priority: "info", title: "Payment is clearing", body: `Your bank is processing the payment for ${tx.item_title}. Nothing ships until it clears.`, link: `/transactions/${tx.id}`, groupKey: `clear:${tx.id}` });
  if (status === "requires_authentication") {
    await db().from("transactions").update({ status: "PAYMENT_AUTHENTICATION_REQUIRED" }).eq("id", tx.id).eq("status", "PENDING_PAYMENT");
    const open = await db().from("approvals").select("id").eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending").limit(1).maybeSingle();
    if (open.data) return;
    await db().from("approvals").insert({ user_id: tx.buyer_user_id, kind: "payment_authentication", title: "Verify your payment", summary: `Your bank needs you to confirm the ${usd(tx.total_cents)} payment for ${tx.item_title}.`, payload: { provider_ref: result.providerRef, client_secret: result.clientSecret ?? null }, transaction_id: tx.id });
    return notify({ userId: tx.buyer_user_id, priority: "action", title: "Payment verification needed", body: `Confirm the ${usd(tx.total_cents)} payment for ${tx.item_title}.`, link: `/transactions/${tx.id}` });
  }
  await notify({ userId: tx.buyer_user_id, priority: "action", title: "Payment failed", body: result.failureReason ?? "The payment could not be completed.", link: `/transactions/${tx.id}` });
  await cancelTransaction(tx.id, `Payment failed: ${result.failureReason ?? "declined"}`);
}

export async function onPaymentSucceeded(tx: Transaction) {
  const pay = (await db().from("payments").select("*").eq("transaction_id", tx.id).eq("status", "succeeded").limit(1).maybeSingle()).data as PaymentRow | null;
  if (pay) await ledger({ kind: "charge", amountCents: pay.amount_cents, provider: pay.provider, providerRef: pay.provider_ref, entryKey: `charge:${pay.id}`, transactionId: tx.id, userId: tx.buyer_user_id });
  const upd = await db().from("transactions").update({ status: "PAID", paid_at: new Date().toISOString() }).eq("id", tx.id).in("status", ["PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"]).select("id");
  if (!upd.data?.length) {
    // The deal was canceled while the bank was still working on it: never keep that money.
    if ((await loadTx(tx.id)).status === "CANCELED") await refundBuyer(tx, `late:${tx.id}`);
    return;
  }
  if (tx.spending_reservation_id) await db().rpc("settle_spend", { p_reservation: tx.spending_reservation_id, p_status: "captured", p_transaction: tx.id });
  if (tx.reservation_id) {
    const { data: held } = await db().rpc("commit_listing", { p_reservation: tx.reservation_id });
    if (!held && (await db().from("reservations").select("status").eq("id", tx.reservation_id).single()).data?.status !== "committed") {
      await refundBuyer(tx, `lost:${tx.id}`);
      await db().from("transactions").update({ status: "REFUNDED", status_reason: "The hold on this item ran out before payment cleared." }).eq("id", tx.id);
      return notify({ userId: tx.buyer_user_id, priority: "important", title: `Refunded: ${tx.item_title}`, body: "The hold ran out before your payment cleared, so you got everything back.", link: `/transactions/${tx.id}` });
    }
  }
  await db().from("approvals").update({ status: "superseded" }).eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending");
  await db().from("transactions").update({ status: "AWAITING_FULFILLMENT" }).eq("id", tx.id).eq("status", "PAID");
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Purchase confirmed: ${tx.item_title}`, body: `${usd(tx.total_cents)} paid, ${tx.reference}`, link: `/transactions/${tx.id}` });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Sold: ${tx.item_title}`, body: `Payment received. You'll get ${usd(tx.seller_net_cents)} once the buyer has had time to inspect it.`, link: `/transactions/${tx.id}` });
  for (const [u, a] of [[tx.buyer_user_id, tx.buyer_agent_id], [tx.seller_user_id, tx.seller_agent_id]] as const) {
    await logActivity({ userId: u, agentId: a, type: "payment.succeeded", title: "Payment processed", detail: tx.reference, tone: "positive", refs: { transaction_id: tx.id } });
  }
  await emit("fulfillment.start", { transaction_id: tx.id }, { dedupeKey: `fulfill:${tx.id}` });
  await emit("upgrade.evaluate", { transaction_id: tx.id }, { dedupeKey: `upg:paid:${tx.id}` });
}

/** Returns the buyer's money and, if the seller was already paid, takes their share back. Safe to repeat. */
export async function refundBuyer(tx: Transaction, key: string, cents?: number): Promise<{ ok: boolean }> {
  const pay = (await db().from("payments").select("*").eq("transaction_id", tx.id).in("status", ["succeeded", "refunded"]).limit(1).maybeSingle()).data as PaymentRow | null;
  if (!pay?.provider_ref) return { ok: false };
  const provider = paymentProvider();
  if (pay.status !== "refunded") {
    const back = Math.min(pay.amount_cents, cents ?? pay.amount_cents);
    if (back <= 0) return { ok: false };
    const r = await provider.refund(pay.provider_ref, back, `refund:${tx.id}`);
    if (!r.ok) return { ok: false };
    await db().from("payments").update({ status: "refunded", refunded_cents: back }).eq("id", pay.id);
    await ledger({ kind: "refund", amountCents: -back, provider: pay.provider, providerRef: r.providerRef, entryKey: `refund:${pay.id}`, transactionId: tx.id, userId: tx.buyer_user_id });
  }
  await db().rpc("refund_spend", { p_transaction: tx.id });
  await recoverPayout(tx, key);
  return { ok: true };
}

/** Stops a payout that hasn't left, or reverses one that has. A failed reversal goes to staff rather than being lost. */
export async function recoverPayout(tx: Transaction, key: string) {
  const { data: stopped } = await db().from("payouts").update({ status: "canceled" }).eq("transaction_id", tx.id).in("status", ["pending", "held", "failed"]).select("id");
  if (stopped?.length) return;
  const { data: po } = await db().from("payouts").select("*").eq("transaction_id", tx.id).in("status", ["scheduled", "in_transit", "paid"]).maybeSingle();
  if (!po) return;
  const rev = await paymentProvider().reversePayout(po.provider_ref ?? "", po.amount_cents, `reverse:${tx.id}`).catch((e: Error) => ({ ok: false, providerRef: e.message }));
  if (!rev.ok) {
    await db().from("risk_flags").upsert({ user_id: tx.seller_user_id, transaction_id: tx.id, code: "payout_reversal_failed", score: 5, detail: `${usd(po.amount_cents)} could not be taken back (${key}).` }, { ignoreDuplicates: true });
    return;
  }
  await db().from("payouts").update({ status: "reversed", reversal_ref: rev.providerRef }).eq("id", po.id);
  await ledger({ kind: "payout_reversal", amountCents: po.amount_cents, provider: po.provider, providerRef: rev.providerRef, entryKey: `reverse:${po.id}`, transactionId: tx.id, userId: tx.seller_user_id });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Payout reversed: ${usd(po.amount_cents)}`, body: `${tx.item_title} was refunded to the buyer.`, link: `/transactions/${tx.id}` });
}

/** Sends a seller their net proceeds, after the inspection window. One payout per transaction, enforced by the database. */
export async function processPayout(txId: string) {
  const { data: po } = await db().from("payouts").select("*").eq("transaction_id", txId).maybeSingle();
  if (!po || !["pending", "held", "failed"].includes(po.status)) return;
  const tx = await loadTx(txId);
  if (tx.status !== "COMPLETED") return;
  const provider = paymentProvider();
  const { data: account } = await db().from("payout_accounts").select("*").eq("user_id", po.user_id).eq("status", "active").eq("provider", provider.id).order("is_default", { ascending: false }).limit(1).maybeSingle();
  if (!account) {
    if (po.status === "held") return;
    await db().from("payouts").update({ status: "held" }).eq("id", po.id);
    return notify({ userId: po.user_id, priority: "action", title: "Connect a payout account", body: `${usd(po.amount_cents)} from ${tx.item_title} is waiting for you.`, link: "/wallet" });
  }
  const pay = await latestPayment(txId);
  // Postage they still owe comes out first.
  const kept = await withholdFrom(po.id, tx, po.amount_cents), sending = po.amount_cents - kept;
  const r = sending === 0 ? { status: "paid" as const, providerRef: "" } : await provider.payout({ amountCents: sending, accountRef: account.provider_account_ref, idempotencyKey: `payout:${tx.id}`, transferGroup: tx.reference, chargeRef: pay?.charge_ref });
  await db().from("payouts").update({ status: r.status, amount_cents: sending, provider: provider.id, provider_ref: r.providerRef || null, payout_account_id: account.id, is_sandbox: provider.sandbox, available_at: new Date().toISOString() }).eq("id", po.id);
  if (r.status === "failed") throw new Error("payout failed");
  await ledger({ kind: "payout", amountCents: -sending, provider: provider.id, providerRef: r.providerRef, entryKey: `payout:${po.id}`, transactionId: tx.id, userId: po.user_id });
  await ledger({ kind: "platform_fee", amountCents: tx.platform_fee_cents, provider: provider.id, entryKey: `fee:${tx.id}`, transactionId: tx.id });
  await notify({ userId: po.user_id, priority: "important", title: `Payout sent: ${usd(sending)}`, body: `${tx.item_title}, ${tx.reference}${kept ? `. ${usd(kept)} went to shipping you owed.` : ""}`, link: `/transactions/${tx.id}` });
}

/** The buyer finished (or abandoned) 3-D Secure. */
export async function completeAuthentication(txId: string, userId: string, outcome: "approve" | "fail") {
  const tx = await loadTx(txId);
  if (tx.buyer_user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (tx.status !== "PAYMENT_AUTHENTICATION_REQUIRED") return;
  const pay = await latestPayment(tx.id);
  if (pay?.status !== "requires_authentication") return;
  const r = await paymentProvider().confirmAuthentication(pay.provider_ref!, outcome);
  await db().from("approvals").update({ status: outcome === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString() }).eq("transaction_id", tx.id).eq("kind", "payment_authentication").eq("status", "pending");
  return applyPayment(tx, pay, r);
}

// ──────────────────────────────────────────────────────────────────────────
// Fulfillment
// ──────────────────────────────────────────────────────────────────────────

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

  const kept = (await db().from("shipments").select("to_address, from_address").eq("transaction_id", tx.id).maybeSingle()).data;
  const to = kept?.to_address ?? (await shipTo(tx.buyer_user_id)), from = kept?.from_address ?? (await shipFrom(tx.seller_user_id));
  const save = async (row: Record<string, unknown>) => must(await db().from("shipments").upsert({ transaction_id: tx.id, method: "ship", ...row }, { onConflict: "transaction_id" }).select("id").single(), "shipment").id as string;
  if (!to || !from) {
    await save({ status: "pending" });
    await notify({ userId: to ? tx.seller_user_id : tx.buyer_user_id, priority: "action", title: "Your agent needs an address", body: `Add ${to ? "the address you're sending from" : "your delivery address"} so your agent can get the shipping label for ${tx.item_title}.`, link: `/settings?tab=addresses&resume=${tx.id}` });
    return;
  }
  const provider = shippingProvider(), fee = insuranceCost(tx.price_cents), insured = insuredFor(tx.price_cents);
  let rate = (tx.terms as { shipping_rate?: Rate }).shipping_rate ?? null;
  if (!rate) {
    const rates = await provider.rates(toAddr(from), toAddr(to), parcelFor(l));
    if (!rates.length) throw new Error("no carrier rates for a paid order");
    rate = affordableRate(rates, tx.shipping_cents, fee, (tx.terms as { shipping_service?: { carrier: string; service: string } }).shipping_service);
    if (!rate) {
      // The price moved after the buyer paid. Nobody has agreed to the difference yet, so nothing is bought.
      const short = shippingCharge(rates[0].rateCents, fee) - tx.shipping_cents;
      await save({ status: "pending", to_address: to, from_address: from, is_simulated: provider.sandbox });
      await db().from("transactions").update({ terms: { ...tx.terms, shipping_short_cents: short } }).eq("id", tx.id);
      await notify({ userId: tx.seller_user_id, priority: "action", title: `Shipping went up ${usd(short)}`, body: `The carrier raised its price for ${tx.item_title} after the deal. Take it from your payout to get the label, or the order is refunded.`, link: `/transactions/${tx.id}` });
      return;
    }
    // Remembered before buying, so a retry buys this exact quote again and gets the same label.
    await db().from("transactions").update({ terms: { ...tx.terms, shipping_rate: rate } }).eq("id", tx.id);
  }
  const label = await provider.buyLabel(rate, insured);
  const eta = new Date(Date.now() + (l.handling_days + rate.days) * 864e5).toISOString().slice(0, 10);
  const shipmentId = await save({
    provider: provider.id, carrier: label.carrier, service: label.service, tracking_number: label.trackingNumber, tracking_url: label.trackingUrl, status: "label_created", from_address: from, to_address: to,
    packaging_instructions: cat?.packaging ?? null, insured_cents: insured ?? null, eta, is_simulated: provider.sandbox,
    events: [{ at: new Date().toISOString(), status: "label_created", detail: `${label.carrier} ${label.service} label ready` }],
  });
  const { data: had } = await db().from("shipping_labels").select("id").eq("shipment_id", shipmentId).eq("kind", "outbound").limit(1);
  if (!had?.length) must(await db().from("shipping_labels").insert({ shipment_id: shipmentId, provider: provider.id, provider_ref: label.providerRef, carrier: label.carrier, service: label.service, rate_cents: label.rateCents, tracking_number: label.trackingNumber, label_url: label.labelUrl, is_test: provider.sandbox }), "label");
  await ledger({ kind: "shipping_label", amountCents: -(label.rateCents + fee), provider: provider.id, providerRef: label.providerRef, entryKey: `label:${label.providerRef}`, transactionId: tx.id });
  await notify({ userId: tx.seller_user_id, priority: "important", title: `Shipping label ready: ${tx.item_title}`, body: `Print it, pack the box and hand it to ${label.carrier} by ${shipBy(tx, l.handling_days).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}.`, link: `/transactions/${tx.id}` });
  await notify({ userId: tx.buyer_user_id, priority: "info", title: `${tx.item_title} is being prepared`, body: `Tracking: ${label.carrier} ${label.trackingNumber}`, link: `/transactions/${tx.id}` });
  await logActivity({ userId: tx.seller_user_id, type: "shipment.created", title: `${tx.item_title} sold for ${usd(tx.price_cents)}`, detail: "Shipping label ready", tone: "positive", refs: { transaction_id: tx.id } });
  await logActivity({ userId: tx.buyer_user_id, type: "shipment.created", title: `Label created for ${tx.item_title}`, detail: `${label.carrier}, ETA ${eta}`, refs: { transaction_id: tx.id } });
  if (provider.sandbox) await emit("shipment.advance", { transaction_id: tx.id, to: "in_transit" }, { delayMs: serverEnv.sandboxShippingStepMs, dedupeKey: `ship:${tx.id}:in_transit` });
}
/** The day a seller has to hand it over. They set the handling time themselves. */
export const shipBy = (tx: Pick<Transaction, "paid_at" | "created_at">, handlingDays: number) => new Date(new Date(tx.paid_at ?? tx.created_at).getTime() + handlingDays * 864e5);

/** The seller agrees to pay a price rise out of this sale. */
export async function coverShipping(txId: string, userId: string) {
  const tx = await loadTx(txId);
  if (tx.seller_user_id !== userId) throw Object.assign(new Error("Only the seller can do this"), { status: 403 });
  const { shipping_short_cents: short, ...terms } = tx.terms as { shipping_short_cents?: number } & Record<string, unknown>;
  if (tx.status !== "AWAITING_FULFILLMENT" || !short) return { ok: false, code: "not_eligible" };
  if (tx.seller_net_cents <= short) return { ok: false, code: "costs_more" };
  const upd = await db().from("transactions").update({ shipping_cents: tx.shipping_cents + short, seller_net_cents: tx.seller_net_cents - short, terms }).eq("id", tx.id).eq("seller_net_cents", tx.seller_net_cents).select("id");
  if (!upd.data?.length) return { ok: false, code: "not_eligible" };
  await emit("fulfillment.start", { transaction_id: tx.id });
  return { ok: true };
}

/** A free collection from the seller's door, when the carrier offers one. */
export async function bookCollection(txId: string, userId: string) {
  const tx = await loadTx(txId);
  if (tx.seller_user_id !== userId) throw Object.assign(new Error("Only the seller can do this"), { status: 403 });
  const { data: s } = await db().from("shipments").select("id, status, events, from_address, shipping_labels(provider_ref, kind)").eq("transaction_id", tx.id).maybeSingle();
  const label = (s?.shipping_labels as { provider_ref: string; kind: string }[] | undefined)?.find((x) => x.kind === "outbound");
  if (!s || s.status !== "label_created" || !label) return { ok: false, code: "not_eligible" };
  const r = await shippingProvider().schedulePickup({ providerRef: label.provider_ref }, toAddr(s.from_address));
  if (!r.ok) return { ok: false, code: "no_collection" };
  await db().from("shipments").update({ status: "pickup_scheduled", events: [...(s.events ?? []), { at: new Date().toISOString(), status: "pickup_scheduled", detail: `Collection ${r.window}` }] }).eq("id", s.id).eq("status", "label_created");
  return { ok: true, window: r.window };
}

const UNSENT = ["pending", "label_created", "pickup_scheduled"];
/**
 * Who's out of pocket for postage when a sale is undone. An unused label is handed back to the carrier; a used one is
 * the seller's to pay. Never Amidly's.
 */
export async function settlePostage(tx: Transaction, key: string) {
  if (tx.delivery_method !== "ship") return;
  const { data: s } = await db().from("shipments").select("status, shipping_labels(provider_ref, rate_cents, kind)").eq("transaction_id", tx.id).maybeSingle();
  const label = (s?.shipping_labels as { provider_ref: string; rate_cents: number; kind: string }[] | undefined)?.find((x) => x.kind === "outbound");
  if (!s || !label) return;
  if (UNSENT.includes(s.status) && (await shippingProvider().voidLabel(label.provider_ref))) {
    await ledger({ kind: "shipping_label", amountCents: label.rate_cents, provider: shippingProvider().id, providerRef: label.provider_ref, entryKey: `void:${label.provider_ref}`, transactionId: tx.id });
    return;
  }
  await sellerOwes(tx, tx.shipping_cents, key);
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

/** Real sales always get this long. INSPECTION_WINDOW_MS only speeds up sandbox ones. */
const INSPECTION_DAYS = 3;
async function markDelivered(txId: string) {
  const upd = await db().from("transactions").update({ status: "DELIVERED", delivered_at: new Date().toISOString() }).eq("id", txId).in("status", ["SHIPPED", "AWAITING_FULFILLMENT"]).select("*");
  const tx = upd.data?.[0] as Transaction | undefined;
  if (!tx) return;
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Delivered: ${tx.item_title}`, body: tx.is_simulated ? "Inspect it now, and report any issue before the seller is paid." : `Check it now. The seller is paid in ${INSPECTION_DAYS} days unless you report a problem.`, link: `/transactions/${tx.id}` });
  await notify({ userId: tx.seller_user_id, priority: "info", title: `${tx.item_title} was delivered`, body: "Your payout releases after the buyer's inspection window.", link: `/transactions/${tx.id}` });
  await emit("transaction.complete", { transaction_id: tx.id }, { delayMs: tx.is_simulated ? serverEnv.inspectionWindowMs : INSPECTION_DAYS * 864e5, dedupeKey: `complete:${tx.id}` });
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
  const open = await db().from("disputes").select("id").eq("transaction_id", txId).in("status", ["open", "awaiting_response", "under_review"]).limit(1).maybeSingle();
  if (open.data) return;
  const upd = await db().from("transactions").update({ status: "COMPLETED", completed_at: new Date().toISOString() }).eq("id", txId).eq("status", "DELIVERED").select("*");
  const tx = upd.data?.[0] as Transaction | undefined;
  if (!tx) return;
  void recordSignal(tx.buyer_user_id, "purchase", { listingId: tx.listing_id });
  // Delayed settlement: the payout is recorded here, once, and sent by its own retryable step.
  const { error: poErr } = await db().from("payouts").insert({ transaction_id: tx.id, user_id: tx.seller_user_id, provider: paymentProvider().id, amount_cents: tx.seller_net_cents, status: "pending", is_sandbox: paymentProvider().sandbox });
  if (poErr && poErr.code !== "23505") throw new Error(poErr.message);
  await emit("payout.process", { transaction_id: tx.id }, { dedupeKey: `payout:${tx.id}` });
  await addPurchaseToInventory(tx);
  const l = (await db().from("listings").select("product_key, category, condition, region").eq("id", tx.listing_id).single()).data;
  if (l?.product_key) await recordObservation({ productKey: l.product_key, category: l.category, title: tx.item_title, priceCents: tx.price_cents, condition: l.condition, region: l.region, source: "platform_sale" });
  for (const m of [tx.buyer_mission_id, tx.seller_mission_id]) if (m) await db().from("missions").update({ status: "COMPLETED", completed_at: new Date().toISOString(), result: { transaction_id: tx.id, price_cents: tx.price_cents } }).eq("id", m).in("status", ["EXECUTING", "AWAITING_APPROVAL", "NEGOTIATING", "SEARCHING", "ACTIVE"]);
  if (tx.buyer_mission_id) await db().from("buying_intents").update({ status: "fulfilled" }).eq("mission_id", tx.buyer_mission_id).eq("status", "active");
  for (const a of [tx.buyer_agent_id, tx.seller_agent_id]) if (a) {
    const { data } = await db().from("agents").select("completed_transactions").eq("id", a).single();
    await db().from("agents").update({ completed_transactions: (data?.completed_transactions ?? 0) + 1 }).eq("id", a);
  }
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Transaction complete: ${tx.item_title}`, body: "How did it go? Leave a quick review.", link: `/transactions/${tx.id}` });
  await logActivity({ userId: tx.buyer_user_id, agentId: tx.buyer_agent_id, type: "transaction.completed", title: `Completed: ${tx.item_title}`, tone: "positive", refs: { transaction_id: tx.id } });
  await logActivity({ userId: tx.seller_user_id, agentId: tx.seller_agent_id, type: "transaction.completed", title: `${usd(tx.seller_net_cents)} on its way to you`, detail: tx.item_title, tone: "positive", refs: { transaction_id: tx.id } });
  // Upgrade missions: a completed purchase may unlock the paired sale.
  await emit("upgrade.evaluate", { transaction_id: tx.id }, { dedupeKey: `upg:${tx.id}` });
}

/** A finished purchase becomes something you own, unless you turned that off. */
async function addPurchaseToInventory(tx: Transaction) {
  const { data: p } = await db().from("profiles").select("auto_add_purchases").eq("id", tx.buyer_user_id).single();
  if (!p?.auto_add_purchases) return;
  const { data: l } = await db().from("listings").select("*").eq("id", tx.listing_id).single();
  if (!l) return;
  const { data: item } = await db().from("inventory_items").insert({
    user_id: tx.buyer_user_id, title: tx.item_title, brand: l.brand, model: l.model, product_key: l.product_key, category: l.category, subcategory: l.subcategory, specs: l.specs, condition: l.condition, defects: l.disclosures,
    purchase_price_cents: tx.total_cents, purchased_at: (tx.paid_at ?? new Date().toISOString()).slice(0, 10), visibility: "private", weight_oz: l.weight_oz, source_transaction_id: tx.id,
  }).select("id").maybeSingle();
  if (item) await logActivity({ userId: tx.buyer_user_id, type: "inventory.added", title: `Added ${tx.item_title} to your inventory`, refs: { item_id: item.id } });
}

/** Cancels a deal that hasn't been paid. Refuses while a charge is in flight, because its outcome isn't known yet. */
export async function cancelTransaction(txId: string, reason: string) {
  const tx = await loadTx(txId);
  const pay = await latestPayment(txId);
  if (pay && ["created", "processing", "succeeded"].includes(pay.status)) return false;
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

const LABELS = "id, kind, provider_ref, rate_cents";
type LabelRow = { id: string; kind: string; provider_ref: string; rate_cents: number };
async function returnParts(tx: Transaction) {
  const { data: s } = await db().from("shipments").select(`id, method, to_address, from_address, shipping_labels(${LABELS})`).eq("transaction_id", tx.id).maybeSingle();
  if (!s || s.method !== "ship" || !s.to_address || !s.from_address) return null;
  const l = must(await db().from("listings").select("*").eq("id", tx.listing_id).single(), "listing") as Listing;
  return { s: s as unknown as { id: string; shipping_labels: LabelRow[] }, from: toAddr(s.to_address), to: toAddr(s.from_address), parcel: parcelFor(l) };
}
/** What sending it back would cost each way, so nobody is surprised. Null for a pickup. */
export async function returnCosts(tx: Transaction) {
  const p = await returnParts(tx).catch(() => null), q = p && (await quoteShipping(p.from, p.to, p.parcel).catch(() => null));
  return q ? { sellerCents: q.cents + tx.shipping_cents, refundIfMindChangedCents: returnRefund({ totalCents: tx.total_cents, outboundCents: tx.shipping_cents, returnLabelCents: q.rate.rateCents, fault: "buyer" }) } : null;
}

/** Approving buys a return label, so whoever it's down to pays for it first. */
export async function approveReturn(returnId: string, sellerId: string): Promise<{ ok: boolean; code?: string }> {
  const r = must(await db().from("returns").select("*, transactions(*)").eq("id", returnId).single(), "return");
  const tx = r.transactions as Transaction;
  if (tx.seller_user_id !== sellerId) throw Object.assign(new Error("forbidden"), { status: 403 });
  const claim = await db().from("returns").update({ status: "approved" }).eq("id", returnId).eq("status", "requested").select("id");
  if (!claim.data?.length) return { ok: false };
  const undo = async (code: string) => { await db().from("returns").update({ status: "requested" }).eq("id", returnId).eq("status", "approved"); return { ok: false, code }; };
  const fault = returnFault(r.reason), p = await returnParts(tx);
  let labelId: string | null = null;
  if (p) {
    const provider = shippingProvider();
    let rate: Rate | undefined;
    try { [rate] = await provider.rates(p.from, p.to, p.parcel); } catch { return undo("no_carrier"); }
    if (!rate) return undo("no_carrier");
    if (fault === "buyer" && returnRefund({ totalCents: tx.total_cents, outboundCents: tx.shipping_cents, returnLabelCents: rate.rateCents, fault }) <= 0) return undo("costs_more");
    // The label back, and the postage out that the buyer is about to be refunded.
    if (fault === "seller" && !(await sellerPrepays(tx, shippingCharge(rate.rateCents) + tx.shipping_cents, `return:${returnId}`))) return undo("needs_card");
    const label = await provider.buyLabel(rate);
    labelId = must(await db().from("shipping_labels").insert({ shipment_id: p.s.id, kind: "return", provider: provider.id, provider_ref: label.providerRef, carrier: label.carrier, service: label.service, rate_cents: label.rateCents, tracking_number: label.trackingNumber, label_url: label.labelUrl, is_test: provider.sandbox }).select("id").single(), "label").id;
    await ledger({ kind: "shipping_label", amountCents: -label.rateCents, provider: provider.id, providerRef: label.providerRef, entryKey: `label:${label.providerRef}`, transactionId: tx.id });
    await db().from("returns").update({ status: "label_issued", return_label_id: labelId }).eq("id", returnId);
  }
  await notify({ userId: tx.buyer_user_id, priority: "important", title: "Return approved", body: labelId ? "Your return label is ready. Send it within 14 days." : "Arrange the return with the seller.", link: `/transactions/${tx.id}` });
  return { ok: true };
}

export async function refundReturn(returnId: string, sellerOrAdminId: string, isAdmin = false) {
  const r = must(await db().from("returns").select("*, transactions(*)").eq("id", returnId).single(), "return");
  const tx = r.transactions as Transaction;
  if (!isAdmin && tx.seller_user_id !== sellerOrAdminId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (["refunded", "rejected", "canceled"].includes(r.status)) return { ok: false };
  const fault = returnFault(r.reason), shipped = tx.delivery_method === "ship";
  const { data: back } = r.return_label_id ? await db().from("shipping_labels").select("rate_cents").eq("id", r.return_label_id).maybeSingle() : { data: null };
  const cents = returnRefund({ totalCents: tx.total_cents, outboundCents: shipped ? tx.shipping_cents : 0, returnLabelCents: back?.rate_cents ?? 0, fault });
  if (!(await refundBuyer(tx, `return:${returnId}`, cents)).ok) return { ok: false };
  // Already paid for if they approved the return first; `sellerOwes` won't ask twice.
  if (fault === "seller" && shipped) await sellerOwes(tx, tx.shipping_cents, `return:${returnId}`);
  await db().from("returns").update({ status: "refunded", refund_cents: cents }).eq("id", returnId);
  await db().from("transactions").update({ status: "REFUNDED", status_reason: `Refunded: ${r.reason}` }).eq("id", tx.id);
  await notify({ userId: tx.buyer_user_id, priority: "important", title: `Refunded ${usd(cents)}`, body: cents < tx.total_cents ? `${tx.item_title}. Shipping both ways came out of it, because you changed your mind.` : tx.item_title, link: `/transactions/${tx.id}` });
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
  await notify({ userId, priority: "important", title: "Dispute submitted", body: "A human specialist will review the evidence. Nothing is decided automatically.", link: `/transactions/${tx.id}` });
  return { ok: true, disputeId: d.id };
}

export async function resolveDispute(disputeId: string, adminId: string, outcome: "resolved_buyer" | "resolved_seller", resolution: string) {
  const d = must(await db().from("disputes").select("*, transactions(*)").eq("id", disputeId).single(), "dispute");
  const tx = d.transactions as Transaction;
  if (["resolved_buyer", "resolved_seller", "closed"].includes(d.status)) throw Object.assign(new Error("This dispute was already resolved."), { status: 409 });
  if (outcome === "resolved_buyer") {
    if (!(await refundBuyer(tx, `dispute:${disputeId}`)).ok) throw Object.assign(new Error("The refund didn't go through, so the dispute is still open. Try again."), { status: 409 });
    await settlePostage(tx, `dispute:${tx.id}`);
    await db().from("transactions").update({ status: "REFUNDED", status_reason: resolution }).eq("id", tx.id);
  } else {
    // Seller prevails: release the payout exactly once.
    const { data: paid } = await db().from("payouts").select("id").eq("transaction_id", tx.id).limit(1);
    if (paid?.length) await db().from("transactions").update({ status: "COMPLETED", status_reason: resolution }).eq("id", tx.id);
    else {
      await db().from("transactions").update({ status: "DELIVERED", status_reason: resolution, delivered_at: tx.delivered_at ?? new Date().toISOString() }).eq("id", tx.id);
      await db().from("disputes").update({ status: outcome }).eq("id", disputeId); // an open dispute blocks completion
      await completeTransaction(tx.id);
    }
  }
  await db().from("disputes").update({ status: outcome, resolution, resolved_at: new Date().toISOString(), assigned_admin: adminId }).eq("id", disputeId);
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

// ──────────────────────────────────────────────────────────────────────────
// Local pickup: either side can propose another time or place, and the other confirms it
// ──────────────────────────────────────────────────────────────────────────

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
async function pickupFor(txId: string, userId: string) {
  const tx = await loadTx(txId);
  const role = tx.buyer_user_id === userId ? "buyer" as const : tx.seller_user_id === userId ? "seller" as const : null;
  if (!role) throw Object.assign(new Error("forbidden"), { status: 403 });
  const { data: s } = await db().from("shipments").select("*").eq("transaction_id", txId).maybeSingle();
  return { tx, role, s: tx.delivery_method === "pickup" && tx.status === "AWAITING_FULFILLMENT" ? s : null, other: role === "buyer" ? tx.seller_user_id : tx.buyer_user_id };
}
export async function proposePickup(txId: string, userId: string, p: { at: string; place?: string }) {
  const { tx, role, s, other } = await pickupFor(txId, userId);
  if (!s) return { ok: false, code: "not_pickup" };
  if (new Date(p.at).getTime() < Date.now() + 30 * 60e3) return { ok: false, code: "too_soon" };
  await db().from("shipments").update({ pickup_proposal: { by: role, at: p.at, place: p.place || null } }).eq("id", s.id);
  await notify({ userId: other, priority: "action", title: `New pickup time for ${tx.item_title}`, body: `The ${role} suggests ${when(p.at)}${p.place ? ` at ${p.place}` : ""}. Confirm or suggest another.`, link: `/transactions/${tx.id}` });
  return { ok: true };
}
export async function answerPickup(txId: string, userId: string, accept: boolean) {
  const { tx, role, s, other } = await pickupFor(txId, userId);
  const prop = s?.pickup_proposal as { by: string; at: string; place: string | null } | null;
  if (!s || !prop || prop.by === role) return { ok: false, code: "no_proposal" };
  const events = accept ? [...(s.events ?? []), { at: new Date().toISOString(), status: "pickup_scheduled", detail: `Moved to ${when(prop.at)}${prop.place ? ` at ${prop.place}` : ""}` }] : s.events;
  await db().from("shipments").update({ pickup_proposal: null, events, ...(accept ? { pickup_at: prop.at, reminded_at: null, pickup_location: prop.place ? { ...(s.pickup_location ?? {}), label: prop.place, line1: "" } : s.pickup_location } : {}) }).eq("id", s.id);
  await notify({ userId: other, priority: "important", title: accept ? `Pickup confirmed: ${when(prop.at)}` : "They can't make that pickup time", body: accept ? tx.item_title : `The original time for ${tx.item_title} still stands, unless you suggest another.`, link: `/transactions/${tx.id}` });
  return { ok: true };
}
/** Reminds both sides a few hours ahead. */
export async function remindPickups() {
  const { data } = await db().from("shipments").select("id, transaction_id, pickup_at, pickup_location, transactions(item_title, buyer_user_id, seller_user_id, status)")
    .eq("method", "pickup").eq("status", "pickup_scheduled").is("reminded_at", null).gt("pickup_at", new Date().toISOString()).lt("pickup_at", new Date(Date.now() + 4 * 3600e3).toISOString()).limit(50);
  for (const s of data ?? []) {
    const t = s.transactions as unknown as { item_title: string; buyer_user_id: string; seller_user_id: string; status: string };
    const claimed = await db().from("shipments").update({ reminded_at: new Date().toISOString() }).eq("id", s.id).is("reminded_at", null).select("id");
    if (!claimed.data?.length || t.status !== "AWAITING_FULFILLMENT") continue;
    for (const u of [t.buyer_user_id, t.seller_user_id]) await notify({ userId: u, priority: "important", title: `Pickup today: ${t.item_title}`, body: `${when(s.pickup_at)}, ${(s.pickup_location as { label?: string } | null)?.label ?? "the agreed place"}.${u === t.buyer_user_id ? " Bring your 6-digit code." : " Ask for the buyer's code before you hand it over."}`, link: `/transactions/${s.transaction_id}` });
  }
}

/** A buyer went to their bank. The payout stops and a person looks at it. */
export async function onChargeback(paymentRef: string, disputeRef: string, status: "opened" | "won" | "lost") {
  const { data: pay } = await db().from("payments").select("id, transaction_id, amount_cents, provider").eq("provider_ref", paymentRef).maybeSingle();
  if (!pay) return;
  const tx = await loadTx(pay.transaction_id);
  if (status === "opened") {
    await db().from("transactions").update({ status: "DISPUTED", status_reason: "Card chargeback" }).eq("id", tx.id).in("status", ["PAID", "AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "COMPLETED"]);
    await db().from("payouts").update({ status: "held" }).eq("transaction_id", tx.id).eq("status", "pending");
    await db().from("disputes").insert({ transaction_id: tx.id, opened_by: tx.buyer_user_id, reason: "Card chargeback", details: `The buyer disputed this payment with their bank (${disputeRef}).`, status: "under_review" });
    await notify({ userId: tx.seller_user_id, priority: "action", title: `Chargeback: ${tx.item_title}`, body: "The buyer disputed this payment with their bank. Add your evidence so our team can respond.", link: `/transactions/${tx.id}` });
    return;
  }
  if (status === "lost") {
    await ledger({ kind: "chargeback", amountCents: -pay.amount_cents, provider: pay.provider, providerRef: disputeRef, entryKey: `chargeback:${disputeRef}`, transactionId: tx.id });
    await db().from("payments").update({ status: "refunded", refunded_cents: pay.amount_cents }).eq("id", pay.id);
    await db().rpc("refund_spend", { p_transaction: tx.id });
    await recoverPayout(tx, `chargeback:${disputeRef}`);
    await settlePostage(tx, `dispute:${tx.id}`);
    await db().from("transactions").update({ status: "REFUNDED", status_reason: "Chargeback decided for the buyer" }).eq("id", tx.id).eq("status", "DISPUTED");
  }
  await db().from("disputes").update({ status: status === "lost" ? "resolved_buyer" : "resolved_seller", resolution: `The bank decided for the ${status === "lost" ? "buyer" : "seller"}.`, resolved_at: new Date().toISOString() }).eq("transaction_id", tx.id).eq("reason", "Card chargeback").eq("status", "under_review");
  if (status === "won") {
    await db().from("transactions").update({ status: "DELIVERED", status_reason: null }).eq("id", tx.id).eq("status", "DISPUTED");
    await emit("transaction.complete", { transaction_id: tx.id }, { dedupeKey: `complete:cb:${tx.id}` });
  }
}

/** Payouts that waited for a payout account go out through the same step as any other. */
export async function releaseHeldPayouts(userId: string) {
  const { data } = await db().from("payouts").select("id, transaction_id").eq("user_id", userId).eq("status", "held");
  for (const p of data ?? []) await emit("payout.process", { transaction_id: p.transaction_id }, { dedupeKey: `payout:${p.transaction_id}:${Math.floor(Date.now() / 60000)}` });
  return data?.length ?? 0;
}
