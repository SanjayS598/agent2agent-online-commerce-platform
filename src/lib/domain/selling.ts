import "server-only";
import { db } from "@/lib/supabase/admin";
import { parcelFor } from "@/lib/shipping/parcel";
import { typicalShipping } from "./shipping";
import { feeFor } from "./plans";
import { type Fee, minPriceForNet, splitShipping, type ShippingPayer } from "./fees";
import type { ListingPrivate } from "./types";

/** The seller's floor as an item price. Older listings stored a gross minimum, which still applies as entered. */
export function floorPrice(lp: Pick<ListingPrivate, "min_net_cents" | "min_price_cents">, feeRate: Fee, sellerShippingCents: number) {
  return lp.min_net_cents ? minPriceForNet(lp.min_net_cents, feeRate, sellerShippingCents) : lp.min_price_cents;
}

export async function typicalSellerShipping(l: { ships: boolean; shipping_payer: ShippingPayer; postal_code: string | null; weight_oz: number | null; category: string; specs?: Record<string, unknown> | null; price_cents?: number }) {
  return l.ships && l.shipping_payer !== "buyer" ? splitShipping(await typicalShipping(l.postal_code, parcelFor(l), l.price_cents), l.shipping_payer).seller : 0;
}

/** Recomputes the stored gross floor, which the privacy-preserving compatibility check reads. */
export async function syncFloor(listingId: string) {
  const { data: l } = await db().from("listings").select("id, seller_user_id, ships, shipping_payer, postal_code, weight_oz, category, specs, price_cents, listing_private(min_net_cents, min_price_cents)").eq("id", listingId).single();
  const lp = (Array.isArray(l?.listing_private) ? l?.listing_private[0] : l?.listing_private) as ListingPrivate | undefined;
  if (!l || !lp?.min_net_cents) return;
  const min = minPriceForNet(lp.min_net_cents, await feeFor(l.seller_user_id, { pickup: !l.ships }), await typicalSellerShipping(l as never));
  if (min !== lp.min_price_cents) await db().from("listing_private").update({ min_price_cents: min }).eq("listing_id", listingId);
}
/** A plan change moves the fee, so the seller's price floors move with it. */
export async function syncFloorsFor(userId: string) {
  const { data } = await db().from("listings").select("id").eq("seller_user_id", userId).in("status", ["active", "draft"]).limit(500);
  for (const l of data ?? []) await syncFloor(l.id);
}
