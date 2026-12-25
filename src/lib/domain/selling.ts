import "server-only";
import { db } from "@/lib/supabase/admin";
import { CATEGORY_BY_SLUG } from "@/lib/catalog";
import { estimateShipping } from "@/lib/shipping/provider";
import { feeFor } from "./plans";
import { type Fee, minPriceForNet, splitShipping, type ShippingPayer } from "./fees";
import type { Listing, ListingPrivate } from "./types";

/** The seller's floor as an item price. Older listings stored a gross minimum, which still applies as entered. */
export function floorPrice(lp: Pick<ListingPrivate, "min_net_cents" | "min_price_cents">, feeRate: Fee, sellerShippingCents: number) {
  return lp.min_net_cents ? minPriceForNet(lp.min_net_cents, feeRate, sellerShippingCents) : lp.min_price_cents;
}

export const weightOf = (l: Pick<Listing, "weight_oz" | "category">) => l.weight_oz ?? CATEGORY_BY_SLUG[l.category]?.defaultWeightOz ?? 48;

/** Typical shipping cost before the buyer is known. Once there is a buyer, negotiations use their real distance. */
export const typicalShipping = (fromZip: string | null, weightOz: number) => estimateShipping(fromZip, fromZip && Number(fromZip.slice(0, 1)) >= 5 ? "10001" : "60601", weightOz);

export async function typicalSellerShipping(l: { ships: boolean; shipping_payer: ShippingPayer; postal_code: string | null; weight_oz: number | null; category: string }) {
  return l.ships ? splitShipping(await typicalShipping(l.postal_code, weightOf(l)), l.shipping_payer).seller : 0;
}

/** Recomputes the stored gross floor, which the privacy-preserving compatibility check reads. */
export async function syncFloor(listingId: string) {
  const { data: l } = await db().from("listings").select("id, seller_user_id, ships, shipping_payer, postal_code, weight_oz, category, listing_private(min_net_cents, min_price_cents)").eq("id", listingId).single();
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
