import { beforeEach, expect, it, vi } from "vitest";

const sub = { id: "sub_1", items: { data: [{ id: "si_1", price: { id: "", recurring: { interval: "month" } } }] } };
const update = vi.fn();
vi.mock("stripe", () => ({ default: class { subscriptions = { retrieve: async () => sub, update }; } }));
const { setProPrice, proOffers } = await import("@/lib/payments/stripe-setup");

beforeEach(() => {
  update.mockClear(); sub.items.data[0].price.recurring.interval = "month";
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRO_PRICE_ID: "p5", STRIPE_PRO_YEAR_PRICE_ID: "p54", STRIPE_PRO_OWN_AI_PRICE_ID: "p4", STRIPE_PRO_OWN_AI_YEAR_PRICE_ID: "p43" });
});
const on = (price: string, interval = "month") => Object.assign(sub.items.data[0].price, { id: price, recurring: { interval } });

it("moves a subscription to the price for whose AI it runs on, without charging now", async () => {
  on("p5"); expect(await setProPrice("sub_1", true)).toBe("month");
  expect(update).toHaveBeenCalledWith("sub_1", { items: [{ id: "si_1", price: "p4" }], proration_behavior: "none" });
  on("p43", "year"); expect(await setProPrice("sub_1", false)).toBe("year");
  expect(update).toHaveBeenLastCalledWith("sub_1", { items: [{ id: "si_1", price: "p54" }], proration_behavior: "none" });
});
it("leaves it alone when it's right already, set by hand, or has no counterpart", async () => {
  on("p4"); expect(await setProPrice("sub_1", true)).toBeNull();
  on("custom"); expect(await setProPrice("sub_1", true)).toBeNull();
  delete process.env.STRIPE_PRO_OWN_AI_PRICE_ID; on("p5"); expect(await setProPrice("sub_1", true)).toBeNull();
  expect(update).not.toHaveBeenCalled();
});
it("only offers what has a price in Stripe", () => {
  delete process.env.STRIPE_PRO_OWN_AI_YEAR_PRICE_ID;
  expect(proOffers().map((o) => o.cents)).toEqual([500, 5400, 250]);
});
