/** Fee, tax and total computation. Every spending check uses the all-in total. */
const TAX_BPS_BY_REGION: Record<string, number> = {
  CA: 725, NY: 400, TX: 625, WA: 650, IL: 625, MA: 625, NJ: 663, FL: 600, CO: 290, OR: 0, MT: 0, NH: 0, DE: 0,
};
export const DEFAULT_TAX_BPS = 600;

export function taxBpsFor(region?: string | null) {
  if (!region) return DEFAULT_TAX_BPS;
  return TAX_BPS_BY_REGION[region.toUpperCase()] ?? DEFAULT_TAX_BPS;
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
  platformFeeBps: number;
}): DealQuote {
  const { priceCents, shippingCents, shippingPaidBy } = input;
  const buyerShip = shippingPaidBy === "buyer" ? shippingCents : shippingPaidBy === "split" ? Math.ceil(shippingCents / 2) : 0;
  const sellerShip = shippingCents - buyerShip;
  const taxCents = Math.round((priceCents * taxBpsFor(input.buyerRegion)) / 10000);
  const platformFeeCents = Math.round((priceCents * input.platformFeeBps) / 10000);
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
