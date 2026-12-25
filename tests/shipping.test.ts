import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insuranceCost, quoteDeal, returnFault, returnRefund, shippingCharge } from "@/lib/domain/fees";
import { parcelFor, tooBig } from "@/lib/shipping/parcel";
import { shippingAvailable, shippingProvider } from "@/lib/shipping/provider";
import { affordableRate, pickRate } from "@/lib/domain/shipping";
import { SHIP_GRACE_DAYS, shipDeadline } from "@/lib/domain/ship-sweep";

const rate = (carrier: string, service: string, rateCents: number, days = 4) => ({ id: service, shipmentRef: "s", carrier, service, rateCents, days });
beforeEach(() => { for (const k of ["EASYPOST_API_KEY", "STRIPE_SECRET_KEY"]) delete process.env[k]; });
afterEach(() => { vi.unstubAllGlobals(); for (const k of ["EASYPOST_API_KEY", "STRIPE_SECRET_KEY"]) delete process.env[k]; });

describe("Amidly never pays for shipping", () => {
  it("collects at least the label, the insurance and the card cost, whatever the price", () => {
    for (let r = 1; r < 60_000; r += 37) for (const value of [5000, 20000, 90000]) {
      const i = insuranceCost(value), paid = shippingCharge(r, i);
      expect(paid - paid * 0.029).toBeGreaterThanOrEqual(r + i - 1e-6);
    }
  });
  it("keeps the whole amount back however it's split", () => {
    for (const p of ["buyer", "seller", "split"] as const) {
      const q = quoteDeal({ priceCents: 25000, shippingCents: 1501, shippingPaidBy: p, buyerRegion: "TX", fee: 700 });
      expect(q.totalCents - q.taxCents - q.platformFeeCents - q.sellerNetCents).toBe(1501);
    }
  });
  it("never picks a label that costs more than was collected", () => {
    const rates = [rate("USPS", "Ground", 900), rate("UPS", "Ground", 1200), rate("FedEx", "Home", 1500)];
    expect(affordableRate(rates, shippingCharge(1200), 0, { carrier: "UPS", service: "Ground" })?.carrier).toBe("UPS");
    expect(affordableRate(rates, shippingCharge(1000), 0, { carrier: "UPS", service: "Ground" })?.carrier).toBe("USPS");
    expect(affordableRate(rates, shippingCharge(899), 0)).toBeNull();
    expect(affordableRate(rates, shippingCharge(900), 200)).toBeNull(); // insurance counts too
  });
  it("refunds everything when it's the seller's fault, and all but postage when it isn't", () => {
    const p = { totalCents: 12000, outboundCents: 1000, returnLabelCents: 900 };
    expect(returnFault("changed mind")).toBe("buyer"); for (const r of ["not as described", "damaged", "missing parts", "Other"]) expect(returnFault(r)).toBe("seller");
    expect(returnRefund({ ...p, fault: "seller" })).toBe(12000); expect(returnRefund({ ...p, fault: "buyer" })).toBe(10100);
    expect(returnRefund({ ...p, totalCents: 1500, fault: "buyer" })).toBe(0);
  });
});

describe("real and pretend never mix", () => {
  it("buys no real postage with sandbox money, and sells no pretend postage for real money", () => {
    process.env.EASYPOST_API_KEY = "EZAK_live"; expect(shippingProvider().sandbox).toBe(true);
    process.env.STRIPE_SECRET_KEY = "sk_live_x"; expect(shippingProvider()).toMatchObject({ id: "easypost", sandbox: false }); expect(shippingAvailable()).toBe(true);
    process.env.EASYPOST_API_KEY = "EZTK_test"; expect(shippingAvailable()).toBe(false);
    delete process.env.EASYPOST_API_KEY; expect(shippingAvailable()).toBe(false);
    process.env.STRIPE_SECRET_KEY = "sk_test_x"; expect(shippingAvailable()).toBe(true);
  });
});

describe("EasyPost", () => {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const stub = (f: (path: string, body: any) => Response) => { const calls: string[] = []; vi.stubGlobal("fetch", vi.fn(async (u: string, i: RequestInit) => { const p = u.replace("https://api.easypost.com/v2", ""); calls.push(`${i.method} ${p}`); return f(p, i.body ? JSON.parse(i.body as string) : undefined); })); return calls; };
  beforeEach(() => { process.env.EASYPOST_API_KEY = "EZTK_x"; });
  it("sends the box size and buys the exact quote", async () => {
    let sent: { shipment: { parcel: unknown } } | undefined;
    const calls = stub((p, b) => { if (p === "/shipments") { sent = b; return json({ id: "shp_1", rates: [{ id: "r2", carrier: "UPS", service: "Ground", rate: "12.40" }, { id: "r1", carrier: "USPS", service: "Ground", rate: "8.05", delivery_days: 3 }] }); } return json({ id: "shp_1", tracking_code: "9400", postage_label: { label_url: "https://x/l.png" }, selected_rate: { carrier: "USPS", service: "Ground", rate: "8.05" } }); });
    const [r] = await shippingProvider().rates({ postal_code: "78701" }, { postal_code: "10001" }, { weightOz: 40, lengthIn: 10, widthIn: 8, heightIn: 5 });
    expect(sent!.shipment.parcel).toEqual({ weight: 40, length: 10, width: 8, height: 5 }); expect(r).toMatchObject({ id: "r1", rateCents: 805, shipmentRef: "shp_1" });
    expect(await shippingProvider().buyLabel(r)).toMatchObject({ rateCents: 805, labelUrl: "https://x/l.png", trackingNumber: "9400" });
    expect(calls).toEqual(["POST /shipments", "POST /shipments/shp_1/buy"]);
  });
  it("finds the label it already bought instead of buying another", async () => {
    stub((p) => p.endsWith("/buy") ? json({ error: { message: "already purchased" } }, 422) : json({ id: "s", tracking_code: "9400", postage_label: { label_url: "https://x/l.png" }, selected_rate: { carrier: "USPS", service: "Ground", rate: "8.05" } }));
    expect(await shippingProvider().buyLabel(rate("USPS", "Ground", 805))).toMatchObject({ trackingNumber: "9400", rateCents: 805 });
  });
  it("only books a collection that's free", async () => {
    const calls = stub((p) => json(p === "/pickups" ? { id: "pk", pickup_rates: [{ carrier: "UPS", service: "Same-day", rate: "9.00" }] } : {}));
    expect((await shippingProvider().schedulePickup({ providerRef: "s" }, { postal_code: "78701" })).ok).toBe(false);
    expect(calls).toEqual(["POST /pickups"]);
  });
});

it("measures the box: the seller's, or a usual one for the category", () => {
  expect(parcelFor({ category: "audio", weight_oz: 30, specs: { ship_box: "12x9x4.5" } })).toEqual({ weightOz: 30, lengthIn: 12, widthIn: 9, heightIn: 4.5 });
  expect(parcelFor({ category: "audio", specs: { ship_box: "junk" } })).toEqual({ weightOz: 24, lengthIn: 10, widthIn: 8, heightIn: 5 });
  expect(tooBig({ weightOz: 100, lengthIn: 60, widthIn: 40, heightIn: 20 })).toBe(true); expect(tooBig(parcelFor({ category: "bikes" }))).toBe(false);
});
it("prefers the buyer's carrier, and speed only when it's worth it", () => {
  const rates = [rate("USPS", "Ground", 900, 5), rate("UPS", "Air", 1300, 2), rate("FedEx", "Now", 4000, 1)];
  expect(pickRate(rates)?.service).toBe("Ground"); expect(pickRate(rates, { preferred_carriers: ["UPS"] })?.service).toBe("Air"); expect(pickRate(rates, { delivery_speed: "express" })?.service).toBe("Air"); expect(pickRate([])).toBeNull();
});
it("gives sellers their handling time, then five days", () => {
  const paid = "2027-01-01T00:00:00Z", at = (d: number) => Date.parse(paid) + d * 864e5;
  expect(shipDeadline(paid, 2, at(1.9))).toBe("fine"); expect(shipDeadline(paid, 2, at(2.1))).toBe("late"); expect(shipDeadline(paid, 2, at(2 + SHIP_GRACE_DAYS + 0.1))).toBe("refund");
});
