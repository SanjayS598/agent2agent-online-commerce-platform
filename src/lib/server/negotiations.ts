import "server-only";
import { db } from "@/lib/supabase/admin";
import { imagesFor } from "./queries";
import { catalogImage } from "@/lib/catalog";
import type { NegRow } from "@/components/app/negotiation-row";

export async function negotiationRows(userId: string, opts: { open?: boolean; limit?: number } = {}): Promise<NegRow[]> {
  let q = db().from("negotiations").select("id, status, round, max_rounds, turn, last_buyer_cents, last_seller_cents, agreed_cents, buyer_user_id, buyer_paused, seller_paused, updated_at, listings(title, item_id, product_key)")
    .or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).order("updated_at", { ascending: false }).limit(opts.limit ?? 50);
  if (opts.open) q = q.in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"]);
  const { data } = await q;
  const rows = (data ?? []) as unknown as { id: string; status: string; round: number; max_rounds: number; turn: string | null; last_buyer_cents: number | null; last_seller_cents: number | null; agreed_cents: number | null; buyer_user_id: string; buyer_paused: boolean; seller_paused: boolean; updated_at: string; listings: { title: string; item_id: string; product_key: string | null } }[];
  const imgs = await imagesFor(rows.map((r) => r.listings.item_id));
  return rows.map((r) => {
    const side = r.buyer_user_id === userId ? "buyer" : "seller";
    return { id: r.id, title: r.listings.title, image: imgs.get(r.listings.item_id) ?? catalogImage(r.listings.product_key), side, status: r.status, bid: r.last_buyer_cents, ask: r.last_seller_cents, deal: r.agreed_cents, round: r.round, maxRounds: r.max_rounds, updatedAt: r.updated_at, paused: side === "buyer" ? r.buyer_paused : r.seller_paused, turn: r.turn };
  });
}
