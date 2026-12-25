import { describe, expect, it } from "vitest";
import { minPriceForNet, quoteDeal, sellerNet, splitShipping } from "@/lib/domain/fees";
import { buyerUtility, chooseOffer, decide, enforceGuards, openingPrice, shippingConcession, type PublicState, type Strategy } from "@/lib/domain/negotiation/strategy";
import { nextReduction, recommendPrice, repriceAdvice, type PriceInput } from "@/lib/domain/pricing-model";
import { effectiveAutonomy, sellerStrategyFor } from "@/lib/domain/negotiation/engine";
import { upgradeBudget } from "@/lib/domain/missions";
import { evaluatePurchase, evaluateSale } from "@/lib/domain/transactions";
import { evaluatePair, indicativeBand } from "@/lib/domain/matching";
import { wishlistAlert } from "@/lib/domain/wishlist";
import { digestDue, inQuietHours } from "@/lib/domain/delivery";
import { isEscalation } from "@/lib/domain/account";

describe("net payout", () => {
  it("finds the lowest price that still pays the seller their minimum", () => {
    for (const fee of [0, 400, 800, { bps: 700, overBps: 350, tierCents: 5000 }, { bps: 450, overBps: 350, tierCents: 5000 }]) for (const ship of [0, 799, 2350]) for (let net = 100; net < 400_000; net += 1_319) {
      const p = minPriceForNet(net, fee, ship);
      expect(sellerNet(p, fee, ship)).toBeGreaterThanOrEqual(net);
      expect(sellerNet(p - 1, fee, ship)).toBeLessThan(net);
    }
  });
  it("agrees with the quote buyers and sellers see", () => {
    for (const payer of ["buyer", "seller", "split"] as const) {
      const q = quoteDeal({ priceCents: 51_999, shippingCents: 1_235, shippingPaidBy: payer, buyerRegion: "CA", fee: 800 });
      const s = splitShipping(1_235, payer);
      expect(q.sellerNetCents).toBe(sellerNet(51_999, 800, s.seller));
      expect(q.totalCents).toBe(51_999 + q.taxCents + s.buyer);
      expect(s.buyer + s.seller).toBe(1_235);
    }
  });
});

const pub = (o: Partial<PublicState> = {}): PublicState => ({ askCents: 50_000, marketCents: 48_000, round: 0, maxRounds: 10, theirLast: null, myLast: null, competingBestCents: null, ...o }) as PublicState;
describe("strategies", () => {
  const all: Strategy[] = ["quick", "balanced", "patient", "aggressive", "deadline", "fixed", "max_price"];
  it("never offers past a private limit, whatever the strategy", () => {
    for (const st of all) for (let round = 0; round < 10; round++) for (const theirs of [null, 30_000, 41_000, 47_000, 60_000]) {
      const b = enforceGuards("buyer", { limitCents: 45_000, targetCents: 40_000 }, pub({ round, theirLast: theirs }), decide("buyer", { limitCents: 45_000, targetCents: 40_000 }, pub({ round, theirLast: theirs }), st));
      if ("priceCents" in b && b.priceCents !== undefined) expect(b.priceCents).toBeLessThanOrEqual(45_000);
      const s = enforceGuards("seller", { limitCents: 42_000, targetCents: 50_000 }, pub({ round, theirLast: theirs }), decide("seller", { limitCents: 42_000, targetCents: 50_000 }, pub({ round, theirLast: theirs }), st));
      if ("priceCents" in s && s.priceCents !== undefined) expect(s.priceCents).toBeGreaterThanOrEqual(42_000);
    }
  });
  it("a fixed-price seller never moves", () => {
    const lim = { limitCents: 40_000, targetCents: 50_000 };
    for (let round = 0; round < 8; round++) {
      const m = decide("seller", lim, pub({ round, theirLast: 45_000, myLast: 50_000 }), "fixed");
      if (m.action === "offer") expect(m.priceCents).toBe(50_000);
      expect(m.action).not.toBe("accept");
    }
  });
  it("aggressive buyers open lower than quick ones", () => {
    const lim = { limitCents: 48_000, targetCents: 44_000 };
    expect(openingPrice("buyer", lim, pub(), "aggressive")).toBeLessThan(openingPrice("buyer", lim, pub(), "quick"));
  });
  it("deadline sellers speed up only at the end", () => {
    expect(sellerStrategyFor({ strategy: "deadline", deadline_at: new Date(Date.now() + 20 * 864e5).toISOString() })).toBe("deadline");
    expect(sellerStrategyFor({ strategy: "deadline", deadline_at: new Date(Date.now() + 864e5).toISOString() })).toBe("quick");
  });
});

describe("choosing between sellers", () => {
  it("waits for the others, then takes the best, not the first", () => {
    const held = [{ id: "first", utility: 0.4, heldAt: 1000 }, { id: "better", utility: 0.7, heldAt: 3000 }];
    expect(chooseOffer(held, 1, 5_000, 10_000)).toEqual({ action: "wait", ms: 6_000 });
    expect(chooseOffer(held, 1, 11_000, 10_000)).toEqual({ action: "take", id: "better" });
    expect(chooseOffer(held, 0, 5_000, 10_000)).toEqual({ action: "take", id: "better" });
    expect(chooseOffer([], 2, 5_000, 10_000)).toEqual({ action: "none" });
  });
  it("weighs condition and reputation against price", () => {
    const base = { totalCents: 40_000, budgetCents: 50_000, conditionRank: 4, reputation: 4.8 };
    expect(buyerUtility(base)).toBeGreaterThan(buyerUtility({ ...base, conditionRank: 2 }));
    expect(buyerUtility(base)).toBeGreaterThan(buyerUtility({ ...base, reputation: 3.2 }));
    expect(buyerUtility(base)).toBeGreaterThan(buyerUtility({ ...base, totalCents: 49_000 }));
  });
  it("offers to split shipping only when the seller allowed it and still clears their floor", () => {
    const c = { allowed: true, payer: "buyer" as const, delivery: "ship" as const, tactic: "final_offer", floorWithSplitCents: 40_000, priceCents: 41_000 };
    expect(shippingConcession(c)).toBe("split");
    expect(shippingConcession({ ...c, allowed: false })).toBeNull();
    expect(shippingConcession({ ...c, priceCents: 39_999 })).toBeNull();
    expect(shippingConcession({ ...c, delivery: "pickup" })).toBeNull();
  });
});

const input = (o: Partial<PriceInput> = {}): PriceInput => ({ productKey: "macbook-air-m2-13", condition: "good", specs: {}, defects: [], feeRate: 800, sellerShippingCents: 0, observations: [], competing: [], buyers: 0, daysToSell: null, ...o });
const sale = (priceCents: number, daysAgo: number, platform = true) => ({ priceCents, condition: "good", observedAt: new Date(Date.now() - daysAgo * 864e5).toISOString(), platform });
describe("price recommendation", () => {
  it("says so when there's no evidence", () => {
    const r = recommendPrice(input({ productKey: null }));
    expect(r).toMatchObject({ available: false, tiers: [], confidence: "none", sampleSize: 0 });
  });
  it("orders the tiers and shows proceeds after the fee", () => {
    const r = recommendPrice(input({ observations: Array.from({ length: 10 }, (_, i) => sale(50_000 + i * 200, i * 3)) }));
    const [q, b, m] = r.tiers;
    expect(q.priceCents).toBeLessThan(b.priceCents); expect(b.priceCents).toBeLessThan(m.priceCents);
    for (const t of r.tiers) expect(t.netCents).toBe(sellerNet(t.priceCents, 800));
    expect(r).toMatchObject({ source: "amidly_sales", sampleSize: 10, confidence: "high" });
  });
  it("never claims high confidence from reference or asking prices", () => {
    expect(recommendPrice(input()).confidence).toBe("low");
    expect(recommendPrice(input({ observations: Array.from({ length: 20 }, (_, i) => sale(50_000, i, false)) })).confidence).toBe("medium");
    expect(recommendPrice(input({ productKey: null, competing: [1, 2, 3, 4].map(() => ({ priceCents: 20_000, condition: "good" })) })).confidence).toBe("low");
  });
  it("lowers the value for defects", () => {
    expect(recommendPrice(input({ defects: ["Cracked screen"] })).valueCents!).toBeLessThan(recommendPrice(input()).valueCents!);
  });
});
describe("repricing", () => {
  it("stops at the seller's minimum and at the total cut they allowed", () => {
    let p = 60_000; const seen = [p];
    for (let i = 0; i < 40; i++) { const n = nextReduction({ priceCents: p, stepPct: 5, originalCents: 60_000, maxReductionPct: 20, minPriceCents: 45_000 }); if (n === null) break; expect(n).toBeLessThan(p); p = n; seen.push(p); }
    expect(p).toBe(48_000);
    expect(nextReduction({ priceCents: 45_000, stepPct: 5, originalCents: 60_000, maxReductionPct: 80, minPriceCents: 45_000 })).toBeNull();
  });
  it("only suggests prices above the minimum", () => {
    const s = { priceCents: 60_000, valueCents: 40_000, lowestCompetingCents: 41_000, competing: 4, daysListed: 20, views: 3, negotiations: 0, failedNegotiations: 0, bestFailedOfferCents: null, deadlineDays: 1, minPriceCents: 55_000 };
    expect(repriceAdvice(s)!.priceCents).toBeGreaterThanOrEqual(55_000);
    expect(repriceAdvice({ ...s, minPriceCents: 60_000 })).toBeNull();
  });
});

describe("authority", () => {
  it("a mission can narrow autonomy freely but widen it only with consent", () => {
    const m = (autonomy_override: "scout" | "autonomous", autonomy_consent_at: string | null = null) => ({ autonomy_override, autonomy_consent_at });
    expect(effectiveAutonomy({ autonomy_mode: "negotiate" }, m("scout"))).toBe("scout");
    expect(effectiveAutonomy({ autonomy_mode: "negotiate" }, m("autonomous"))).toBe("negotiate");
    expect(effectiveAutonomy({ autonomy_mode: "negotiate" }, m("autonomous", new Date().toISOString()))).toBe("autonomous");
  });
  it("raising a commitment cap or trusting lower-rated sellers needs the password; tightening doesn't", () => {
    const before = { max_outstanding_cents: 50_000, min_seller_reputation: 4, max_per_transaction_cents: 1, daily_limit_cents: 1, weekly_limit_cents: 1, monthly_limit_cents: 1, max_shipping_cents: 1, approval_threshold_cents: 1, auto_purchase_categories: [], restricted_categories: [] };
    expect(isEscalation(before, { max_outstanding_cents: 60_000 })).toBe(true);
    expect(isEscalation(before, { max_outstanding_cents: 40_000 })).toBe(false);
    expect(isEscalation(before, { min_seller_reputation: 3 })).toBe(true);
    expect(isEscalation(before, { min_seller_reputation: 4.5 })).toBe(false);
  });
  it("sales below the minimum payout, or with a rival offer, go to the seller", () => {
    const s = { autonomy: "autonomous" as const, autoSaleEnabled: true, listingAutoSell: true, netCents: 50_000, minNetCents: 48_000 };
    expect(evaluateSale(s).mode).toBe("autonomous");
    expect(evaluateSale({ ...s, netCents: 47_999 }).mode).toBe("approval");
    expect(evaluateSale({ ...s, comparableOffers: 1, comparableNeedsApproval: true }).mode).toBe("approval");
  });
  it("sellers rated under the buyer's minimum need approval", () => {
    const perms = { max_per_transaction_cents: 100_000, approval_threshold_cents: 100_000, max_shipping_cents: 5_000, auto_purchase_enabled: true, auto_purchase_categories: [], restricted_categories: [], purchasing_paused_until: null, min_seller_reputation: 4.5 } as never;
    const r = evaluatePurchase({ perms, autonomy: "autonomous", category: "audio", totalCents: 10_000, shippingCents: 500, sellerReputation: 4.1 } as never);
    expect(r.mode).toBe("approval");
  });
});

describe("upgrades", () => {
  const u = { maxNetCents: 20_000, maxUpfrontCents: 90_000, committedNetCents: 0, allowUncertain: false, estimateSellCents: 50_000, feeRate: 800 };
  it("spends only committed money unless the owner accepted an estimate", () => {
    expect(upgradeBudget(u)).toBe(20_000);
    expect(upgradeBudget({ ...u, committedNetCents: 46_000 })).toBe(66_000);
    expect(upgradeBudget({ ...u, allowUncertain: true })).toBe(20_000 + sellerNet(45_000, 800));
    expect(upgradeBudget({ ...u, committedNetCents: 99_000 })).toBe(90_000);
  });
});

describe("matching", () => {
  const intent = { required_specs: {}, preferred_specs: {}, keywords: [], min_condition: "fair", delivery: "either", radius_miles: null, brands: [], alternative_keys: [], product_key: null, query: "headphones", title: "Headphones", min_seller_reputation: 0, returns_required: false } as never;
  const item = { title: "Sony WH-1000XM5", brand: "Sony", product_key: "sony-wh1000xm5", condition: "good", specs: {}, ships: true, local_pickup: true, lat: null, lng: null, price_cents: 20_000, accepts_returns: false } as never;
  it("treats brands, reputation and returns as hard requirements", () => {
    const w = (o: object) => ({ ...(intent as object), ...o }) as never;
    expect(evaluatePair(intent, item, 0.5, 4.2).pass).toBe(true);
    expect(evaluatePair(w({ brands: ["Bose"] }), item, 0.5, 4.2).pass).toBe(false);
    expect(evaluatePair(w({ brands: ["sony"] }), item, 0.5, 4.2).pass).toBe(true);
    expect(evaluatePair(w({ min_seller_reputation: 4.5 }), item, 0.5, 4.2).pass).toBe(false);
    expect(evaluatePair(w({ returns_required: true }), item, 0.5, 4.2).pass).toBe(false);
  });
  it("shares budgets only as a wide band", () => {
    for (const c of [8_000, 43_210, 125_000]) { const b = indicativeBand(c); expect(b.high - b.low).toBeGreaterThanOrEqual(5_000); expect(b.low % 5_000).toBe(0); expect(b.low).toBeLessThan(c); }
  });
});

describe("alerts and delivery", () => {
  const w = { lastPrice: 40_000, price: 40_000, target: 35_000, newMatches: 0, bestNew: null, value: 42_000, lastValue: 42_000 };
  it("picks the most useful wishlist alert, or none", () => {
    expect(wishlistAlert(w)).toBeNull();
    expect(wishlistAlert({ ...w, price: 37_000 })?.kind).toBe("price_drop");
    expect(wishlistAlert({ ...w, newMatches: 2, bestNew: 34_000 })?.kind).toBe("in_budget");
    expect(wishlistAlert({ ...w, newMatches: 1, bestNew: 41_000 })?.kind).toBe("new_match");
  });
  it("respects quiet hours that cross midnight", () => {
    const q = { enabled: true, start: "22:00", end: "07:00" };
    expect(inQuietHours(q, new Date("2026-06-01T03:00:00Z"), "UTC")).toBe(true);
    expect(inQuietHours(q, new Date("2026-06-01T12:00:00Z"), "UTC")).toBe(false);
  });
  it("sends one digest per period", () => {
    const now = Date.now(), ago = (h: number) => new Date(now - h * 3600e3).toISOString();
    expect(digestDue("daily", ago(5), now)).toBe(false);
    expect(digestDue("daily", ago(24), now)).toBe(true);
    expect(digestDue("weekly", ago(24), now)).toBe(false);
    expect(digestDue("off", null, now)).toBe(false);
  });
});

describe("auto-buy categories", () => {
  const perms = (list: string[]) => ({ auto_purchase_categories: list, restricted_categories: [] });
  it("treats clearing the list as more authority, because empty means every category", () => {
    expect(isEscalation(perms(["gaming"]), { auto_purchase_categories: [] })).toBe(true);
    expect(isEscalation(perms(["gaming"]), { auto_purchase_categories: ["gaming", "phones"] })).toBe(true);
  });
  it("treats narrowing as less authority", () => {
    expect(isEscalation(perms([]), { auto_purchase_categories: ["gaming"] })).toBe(false);
    expect(isEscalation(perms(["gaming", "phones"]), { auto_purchase_categories: ["gaming"] })).toBe(false);
  });
});
