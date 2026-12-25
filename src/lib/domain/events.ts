import "server-only";
import { db, must } from "@/lib/supabase/admin";

export type MarketEvent =
  | "listing.created" | "listing.updated" | "inventory.discoverable" | "buying_intent.created" | "match.discovered"
  | "negotiation.initiated" | "negotiation.turn" | "offer.received" | "offer.expired" | "offer.accepted"
  | "negotiation.info_answered" | "approval.requested" | "approval.granted" | "approval.rejected"
  | "transaction.commit" | "payment.process" | "payment.succeeded" | "payment.failed" | "fulfillment.start"
  | "shipment.created" | "shipment.advance" | "shipment.delivered" | "transaction.complete" | "mission.created"
  | "mission.resume" | "mission.expired" | "agent.paused" | "trade.discover" | "system.tick" | "opportunities.scan"
  | "upgrade.evaluate" | "mission.compare" | "inventory.match" | "payout.process" | "wishlist.scan" | "external.scan" | "postings.sync" | "notifications.deliver" | "plans.tick" | "trial.notice" | "plan.reprice" | "shipping.sweep" | "liquidation.plan";

/**
 * Durable outbox enqueue. `dedupeKey` makes enqueue idempotent (a repeated
 * enqueue with the same key is ignored), which keeps retries from duplicating work.
 */
export async function emit(type: MarketEvent, payload: Record<string, unknown>, opts: { delayMs?: number; dedupeKey?: string } = {}) {
  const run_at = new Date(Date.now() + (opts.delayMs ?? 0)).toISOString();
  const row = { type, payload, run_at, dedupe_key: opts.dedupeKey ?? null };
  const res = opts.dedupeKey
    ? await db().from("event_queue").upsert(row, { onConflict: "dedupe_key", ignoreDuplicates: true })
    : await db().from("event_queue").insert(row);
  must(res, `emit ${type}`);
  kick();
}

let kicker: (() => void) | null = null;
/** The embedded worker registers itself here so new events are processed promptly. */
export function registerKicker(fn: () => void) { kicker = fn; }
function kick() { kicker?.(); }
