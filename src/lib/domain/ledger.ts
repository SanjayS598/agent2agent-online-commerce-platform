import "server-only";
import { db, must } from "@/lib/supabase/admin";

type Kind = "charge" | "refund" | "payout" | "payout_reversal" | "platform_fee" | "shipping_label" | "chargeback" | "subscription";
/** Append-only financial audit log. `entryKey` makes each entry write-once, so replays can't double count. */
export async function ledger(e: { kind: Kind; amountCents: number; provider: string; providerRef?: string | null; entryKey: string; transactionId?: string | null; userId?: string | null }) {
  must(await db().from("ledger_entries").upsert({
    kind: e.kind, amount_cents: e.amountCents, provider: e.provider, provider_ref: e.providerRef ?? null, entry_key: e.entryKey, transaction_id: e.transactionId ?? null, user_id: e.userId ?? null,
  }, { onConflict: "entry_key", ignoreDuplicates: true }), "ledger");
}
