import "server-only";
import { db } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { paymentProvider } from "@/lib/payments/provider";
import { parcelFor, type Parcel } from "@/lib/shipping/parcel";
import { sandboxShipping, shippingProvider, type Address, type Rate } from "@/lib/shipping/provider";
import { INSURE_FROM_CENTS, insuranceCost, shippingCharge } from "./fees";
import { ledger } from "./ledger";
import type { Listing, Transaction } from "./types";

/**
 * What shipping costs, and who pays it. The rule: a label is bought only when a buyer or seller has already covered it.
 * Every number here comes from the same quote, so the agents, the deal and the label agree.
 */
export interface Prefs { preferred_carriers?: string[] | null; delivery_speed?: string | null }
/** `cents` is what the two people pay between them. */
export interface ShipQuote { cents: number; insuranceCents: number; rate: Rate }

export function pickRate(rates: Rate[], prefs?: Prefs | null): Rate | null {
  const preferred = rates.filter((r) => !prefs?.preferred_carriers?.length || prefs.preferred_carriers.includes(r.carrier));
  const pool = [...(preferred.length ? preferred : rates)].sort((a, b) => a.rateCents - b.rateCents);
  if (!pool.length) return null;
  // Faster, for up to 60% more than the cheapest.
  return prefs?.delivery_speed === "express" ? pool.filter((r) => r.rateCents <= pool[0].rateCents * 1.6).sort((a, b) => a.days - b.days || a.rateCents - b.rateCents)[0] : pool[0];
}
/** The rate that was agreed if it still fits what was collected, otherwise the cheapest that does. Null when none does. */
export function affordableRate(rates: Rate[], collectedCents: number, insuranceCents: number, agreed?: { carrier: string; service: string } | null): Rate | null {
  const ok = rates.filter((r) => shippingCharge(r.rateCents, insuranceCents) <= collectedCents).sort((a, b) => a.rateCents - b.rateCents);
  return ok.find((r) => r.carrier === agreed?.carrier && r.service === agreed?.service) ?? ok[0] ?? null;
}

const FRESH_MS = 60 * 60_000;
const seen = new Map<string, { at: number; q: Promise<ShipQuote | null> }>();
/** A carrier's price for this parcel, or null when none will take it. Remembered for an hour, so haggling doesn't ask every turn. */
export function quoteShipping(from: Address, to: Address, parcel: Parcel, o: { valueCents?: number; prefs?: Prefs | null; fresh?: boolean } = {}): Promise<ShipQuote | null> {
  const provider = shippingProvider(), insuranceCents = insuranceCost(o.valueCents ?? 0);
  const key = JSON.stringify([provider.id, from.line1, from.postal_code, to.line1, to.postal_code, parcel, insuranceCents, o.prefs?.preferred_carriers, o.prefs?.delivery_speed]);
  const hit = seen.get(key);
  if (hit && !o.fresh && Date.now() - hit.at < FRESH_MS) return hit.q;
  const q = provider.rates(from, to, parcel).then((rates) => { const rate = pickRate(rates, o.prefs); return rate && { cents: shippingCharge(rate.rateCents, insuranceCents), insuranceCents, rate }; });
  if (seen.size > 2000) seen.clear();
  seen.set(key, { at: Date.now(), q });
  q.catch(() => seen.delete(key));
  return q;
}
/** For talking about a price before a deal exists. If the carrier can't answer, it guesses high rather than low. */
async function roughly(from: Address, to: Address, parcel: Parcel, o: { valueCents?: number; prefs?: Prefs | null }) {
  try { const q = await quoteShipping(from, to, parcel, o); if (q) return q.cents; } catch (e) { log.warn("shipping quote failed", { error: (e as Error).message }); }
  const [r] = await sandboxShipping.rates(from, to, parcel);
  return shippingCharge(Math.round(r.rateCents * 1.5), insuranceCost(o.valueCents ?? 0));
}

type Row = { name: string; line1: string; line2: string | null; city: string; region: string; postal_code: string; country: string; phone: string | null };
export const toAddr = (a: Row): Address => ({ name: a.name, line1: a.line1, line2: a.line2, city: a.city, region: a.region, postal_code: a.postal_code, country: a.country, phone: a.phone });
export async function defaultAddress(userId: string, kinds: string[]) {
  for (const k of kinds) {
    const { data } = await db().from("user_addresses").select("*").eq("user_id", userId).eq("kind", k).order("is_default", { ascending: false }).limit(1).maybeSingle();
    if (data) return data;
  }
  return null;
}
export const shipTo = (buyerId: string) => defaultAddress(buyerId, ["shipping"]);
export const shipFrom = (sellerId: string) => defaultAddress(sellerId, ["return", "shipping"]);
export const buyerPrefs = async (buyerId: string) => (await db().from("fulfillment_preferences").select("preferred_carriers, delivery_speed").eq("user_id", buyerId).maybeSingle()).data as Prefs | null;

async function dealParts(l: Listing, buyerId: string) {
  const [to, from, prefs, { data: p }] = await Promise.all([shipTo(buyerId), shipFrom(l.seller_user_id), buyerPrefs(buyerId), db().from("profiles").select("postal_code").eq("id", buyerId).single()]);
  const place = (row: Row | null, zip: string | null | undefined): Address => (row ? toAddr(row) : { postal_code: zip ?? "10001" });
  // Insured on the asking price, which is the most this deal is likely to be worth.
  return [place(from, l.postal_code), place(to, p?.postal_code), parcelFor(l), { valueCents: l.price_cents, prefs }] as const;
}
/** Shipping between these two people, while their agents talk. */
export const dealShipping = async (l: Listing, buyerId: string) => roughly(...(await dealParts(l, buyerId)));
/** The price that goes into the deal. Always asked again, and never guessed. */
export async function dealQuote(l: Listing, buyerId: string) {
  const [from, to, parcel, o] = await dealParts(l, buyerId);
  return quoteShipping(from, to, parcel, { ...o, fresh: true });
}
/** Typical cost before there's a buyer: a parcel going a long way across the country. */
export const typicalShipping = (fromZip: string | null, parcel: Parcel, valueCents = 0) =>
  roughly({ postal_code: fromZip ?? "10001" }, { postal_code: fromZip && Number(fromZip.slice(0, 1)) >= 5 ? "10001" : "60601" }, parcel, { valueCents });

export const insuredFor = (cents: number) => (cents >= INSURE_FROM_CENTS ? cents : undefined);

// ── Shipping a seller owes ─────────────────────────────────────────────────
// Kept in the append-only ledger: `owed:` entries are what they owe, `recover:` entries are what came back.

export async function owedBy(userId: string) {
  const { data } = await db().from("ledger_entries").select("amount_cents").eq("user_id", userId).eq("kind", "shipping_label");
  return Math.max(0, -(data ?? []).reduce((n, r) => n + Number(r.amount_cents), 0));
}
const entry = (key: string, tx: Pick<Transaction, "id" | "seller_user_id">, amountCents: number, providerRef?: string) =>
  ledger({ kind: "shipping_label", amountCents, provider: paymentProvider().id, providerRef, entryKey: key, transactionId: tx.id, userId: tx.seller_user_id });

/** Charges a seller's saved card. Only an immediate yes counts. */
async function chargeSeller(tx: Pick<Transaction, "reference" | "seller_user_id" | "item_title">, cents: number, key: string) {
  const provider = paymentProvider();
  const { data: pm } = await db().from("payment_methods").select("provider_ref, provider_customer_ref, test_behavior").eq("user_id", tx.seller_user_id).eq("status", "active").eq("provider", provider.id).eq("kind", "card").order("is_default", { ascending: false }).limit(1).maybeSingle();
  if (!pm) return null;
  const r = await provider.charge({ amountCents: cents, currency: "USD", idempotencyKey: `ship:${key}:${cents}:${pm.provider_ref}`, paymentMethodRef: pm.provider_ref, customerRef: pm.provider_customer_ref, testBehavior: pm.test_behavior, transferGroup: tx.reference, description: `Shipping for ${tx.item_title}, ${tx.reference}`, metadata: { purpose: "shipping" } }).catch(() => null);
  return r?.status === "succeeded" ? r.providerRef : null;
}
/** Paid before anything is bought. Nothing is recorded, and nothing is owed, if it doesn't go through. */
export async function sellerPrepays(tx: Transaction, cents: number, key: string) {
  const ref = await chargeSeller(tx, cents, key);
  if (!ref) return false;
  await entry(`owed:${key}`, tx, -cents);
  await entry(`recover:${key}`, tx, cents, ref);
  return true;
}
/** Postage that's already spent. It comes off their card now, or out of their next payout. */
export async function sellerOwes(tx: Transaction, cents: number, key: string, o: { payoutWaiting?: boolean } = {}) {
  if (cents <= 0) return;
  const { data: known } = await db().from("ledger_entries").select("id").eq("entry_key", `owed:${key}`).maybeSingle();
  if (known) return;
  await entry(`owed:${key}`, tx, -cents);
  const ref = o.payoutWaiting ? null : await chargeSeller(tx, cents, key);
  if (ref) await entry(`recover:${key}`, tx, cents, ref);
}
/** How much of this payout goes to postage they owe. The same answer every time it's asked for one payout. */
export async function withholdFrom(payoutId: string, tx: Transaction, amountCents: number) {
  const key = `recover:payout:${payoutId}`;
  const { data: done } = await db().from("ledger_entries").select("amount_cents").eq("entry_key", key).maybeSingle();
  if (done) return Number(done.amount_cents);
  const take = Math.min(await owedBy(tx.seller_user_id), amountCents);
  if (take > 0) await entry(key, tx, take);
  return take;
}
