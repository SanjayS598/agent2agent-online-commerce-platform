import { describe, expect, it } from "vitest";
import { interpretRules } from "@/lib/ai/interpret";

const now = new Date("2026-12-21T12:00:00Z");
describe("rules interpreter (spec example commands)", () => {
  it("buy with budget", () => {
    const c = interpretRules("Find me a MacBook Air M4 under $800.", now);
    expect(c.intent).toBe("buy");
    expect(c.product_key).toBe("macbook-air-m4-13");
    expect(c.max_cents).toBe(80000);
  });
  it("sell with minimum", () => {
    const c = interpretRules("Sell my old gaming PC for at least $600.", now);
    expect(c.intent).toBe("sell");
    expect(c.product_key).toBe("gaming-pc-rtx4070");
    expect(c.min_cents).toBe(60000);
  });
  it("upgrade with out-of-pocket cap", () => {
    const c = interpretRules("Upgrade my iPhone for less than $200 out of pocket.", now);
    expect(c.intent).toBe("upgrade");
    expect(c.max_cents).toBe(20000);
    expect(c.target_product_key).toBe("iphone-17");
  });
  it("explicit upgrade target", () => {
    const c = interpretRules("Upgrade my iPhone 15 to an iPhone 17 for no more than $250 out of pocket.", now);
    expect(c.product_key).toBe("iphone-15");
    expect(c.target_product_key).toBe("iphone-17");
    expect(c.max_cents).toBe(25000);
  });
  it("liquidation with deadline", () => {
    const c = interpretRules("Sell everything in my apartment before January 15.", now);
    expect(c.intent).toBe("liquidate");
    const d = new Date(c.deadline_iso!); expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2027, 0, 15]);
  });
  it("local radius search", () => {
    const c = interpretRules("Find me a good office chair within 20 miles.", now);
    expect(c.intent).toBe("buy");
    expect(c.product_key).toBe("office-chair");
    expect(c.radius_miles).toBe(20);
  });
  it("pause purchasing", () => {
    const c = interpretRules("Stop making purchases until next month.", now);
    expect(c.intent).toBe("pause_purchasing");
    expect(c.pause_until_iso?.slice(0, 7)).toBe("2027-01");
  });
  it("trade", () => {
    const c = interpretRules("Trade my Nintendo Switch OLED for a Steam Deck", now);
    expect(c.intent).toBe("trade");
    expect(c.product_key).toBe("switch-oled");
    expect(c.target_product_key).toBe("steam-deck-oled");
  });
});

describe("valuation intent", () => {
  it.each(["What is my stuff worth?", "what's my MacBook Air M2 worth", "How much could I get for my PS5?", "value my iPhone 15 Pro"])("recognises %s", (t) => expect(interpretRules(t).intent).toBe("valuation"));
  it("keeps buying requests as buys", () => expect(interpretRules("find me a PS5 worth buying under $400").intent).toBe("buy"));
  it("identifies the product being valued", () => expect(interpretRules("what's my MacBook Air M2 worth").product_key).toBe("macbook-air-m2-13"));
});
