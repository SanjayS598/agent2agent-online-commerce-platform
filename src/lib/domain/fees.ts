/** Fee, tax and total computation. Every spending check uses the all-in total. */
const TAX_BPS_BY_REGION: Record<string, number> = {
  CA: 725, NY: 400, TX: 625, WA: 650, IL: 625, MA: 625, NJ: 663, FL: 600, CO: 290, OR: 0, MT: 0, NH: 0, DE: 0,
};
export const DEFAULT_TAX_BPS = 600;

export function taxBpsFor(region?: string | null) {
  if (!region) return DEFAULT_TAX_BPS;
  return TAX_BPS_BY_REGION[region.toUpperCase()] ?? DEFAULT_TAX_BPS;
}

/**
 * What a sale costs the seller. One rate up to `tierCents`, a lower one on the part above it, like tax brackets,
 * so a higher price never leaves the seller with less. A plain number is a flat rate, used for other marketplaces.
 */
export interface FeeRate { bps: number; overBps: number; tierCents: number }
export type Fee = number | FeeRate;

export function platformFee(priceCents: number, fee: Fee) {
  if (typeof fee === "number") return Math.round((priceCents * fee) / 10000);
  return Math.round((Math.min(priceCents, fee.tierCents) * fee.bps + Math.max(0, priceCents - fee.tierCents) * fee.overBps) / 10000);
}
/** Nothing is shipped, so a pickup never costs more than the pickup rate. */
export const capRate = (r: FeeRate, bps: number): FeeRate => ({ ...r, bps: Math.min(r.bps, bps), overBps: Math.min(r.overBps, bps) });
/** "7% of the first $50, then 3.5%" */
export function describeFee(r: FeeRate) {
  return r.bps === r.overBps ? `${r.bps / 100}%` : `${r.bps / 100}% of the first $${(r.tierCents / 100).toLocaleString("en-US")}, then ${r.overBps / 100}%`;
}

export interface DealQuote {
  priceCents: number;
  shippingCents: number;
  shippingPaidBy: "buyer" | "seller" | "split";
  taxCents: number;
  buyerFeeCents: number;
  platformFeeCents: number;
  totalCents: number; // what the buyer pays, all-in
  sellerNetCents: number; // what the seller receives
}

export function quoteDeal(input: {
  priceCents: number;
  shippingCents: number;
  shippingPaidBy: "buyer" | "seller" | "split";
  buyerRegion?: string | null;
  fee: Fee;
}): DealQuote {
  const { priceCents, shippingCents, shippingPaidBy } = input;
  const buyerShip = shippingPaidBy === "buyer" ? shippingCents : shippingPaidBy === "split" ? Math.ceil(shippingCents / 2) : 0;
  const sellerShip = shippingCents - buyerShip;
  const taxCents = Math.round((priceCents * taxBpsFor(input.buyerRegion)) / 10000);
  const platformFeeCents = platformFee(priceCents, input.fee);
  const buyerFeeCents = 0;
  return {
    priceCents,
    shippingCents,
    shippingPaidBy,
    taxCents,
    buyerFeeCents,
    platformFeeCents,
    totalCents: priceCents + buyerShip + taxCents + buyerFeeCents,
    sellerNetCents: priceCents - platformFeeCents - sellerShip,
  };
}

/** Highest item price whose all-in total stays within a buyer's budget. */
export function maxPriceWithinTotal(totalBudgetCents: number, buyerShippingCents: number, region?: string | null) {
  const bps = taxBpsFor(region);
  return Math.floor(((totalBudgetCents - buyerShippingCents) * 10000) / (10000 + bps));
}

/** What a seller keeps from an item price. */
export function sellerNet(priceCents: number, feeRate: Fee, sellerShippingCents = 0) {
  return priceCents - platformFee(priceCents, feeRate) - sellerShippingCents;
}

/** Lowest item price that still leaves the seller with `netCents` after the fee and any shipping they cover. */
export function minPriceForNet(netCents: number, feeRate: Fee, sellerShippingCents = 0) {
  const need = netCents + sellerShippingCents, r = typeof feeRate === "number" ? { bps: feeRate, overBps: feeRate, tierCents: Infinity } : feeRate;
  let price = Math.ceil((need * 10000) / (10000 - r.bps));
  if (price > r.tierCents) price = r.tierCents + Math.ceil(((need - r.tierCents) * 10000 + r.tierCents * r.bps) / (10000 - r.overBps));
  while (sellerNet(price - 1, feeRate, sellerShippingCents) >= netCents) price--;
  while (sellerNet(price, feeRate, sellerShippingCents) < netCents) price++;
  return price;
}

export type ShippingPayer = "buyer" | "seller" | "split";
/** How a shipping cost divides between the two sides. */
export function splitShipping(shippingCents: number, payer: ShippingPayer) {
  const buyer = payer === "buyer" ? shippingCents : payer === "split" ? Math.ceil(shippingCents / 2) : 0;
  return { buyer, seller: shippingCents - buyer };
}

/**
 * What the two people pay for a label: the carrier's price, any insurance, and the card cost of collecting it. Rounded
 * up, so Amidly never covers part of a label. The item fee doesn't touch this.
 */
const CARD_BPS = 290;
export const shippingCharge = (rateCents: number, insuranceCents = 0) => Math.ceil(((rateCents + insuranceCents) * 10000) / (10000 - CARD_BPS));
export const INSURE_FROM_CENTS = 20000;
/** EasyPost asks 1% of the value, at least $1. Items under $200 go with what the carrier includes. */
export const insuranceCost = (valueCents: number) => (valueCents >= INSURE_FROM_CENTS ? Math.max(100, Math.ceil(valueCents / 100)) : 0);

/** A change of mind is the buyer's cost. Anything wrong with the item is the seller's. */
export const returnFault = (reason: string): "buyer" | "seller" => (/changed (my )?mind/i.test(reason) ? "buyer" : "seller");
/** What the buyer gets back. Sending something back for a change of mind costs them the postage both ways. */
export const returnRefund = (p: { totalCents: number; outboundCents: number; returnLabelCents: number; fault: "buyer" | "seller" }) =>
  p.fault === "seller" ? p.totalCents : Math.max(0, p.totalCents - p.outboundCents - p.returnLabelCents);
