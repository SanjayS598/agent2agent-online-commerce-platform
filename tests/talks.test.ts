import { describe, expect, it } from "vitest";
import { bestNamed, sameThing, searchLine } from "@/lib/agent/chat";
import { interpretRules, reconcile } from "@/lib/ai/interpret";
import { decide, enforceGuards, offerBand, steady, TALK_ROUNDS, type Move, type PublicState, type Side, type Strategy } from "@/lib/domain/negotiation/strategy";

function talk(ask: number, floor: number, limit: number, buyer: Strategy = "balanced", seller: Strategy = "max_price", stubborn = false) {
  const said: Record<Side, number[]> = { buyer: [], seller: [] };
  for (let round = 0; round < TALK_ROUNDS; round++) {
    const side: Side = round % 2 ? "seller" : "buyer", mine = said[side], theirs = said[side === "buyer" ? "seller" : "buyer"];
    const lim = side === "buyer" ? { limitCents: limit, targetCents: Math.min(limit, Math.round(ask * 0.88)) } : { limitCents: floor, targetCents: ask };
    const pub: PublicState = { askCents: ask, marketCents: null, round, maxRounds: TALK_ROUNDS, myLast: mine.at(-1) ?? null, theirLast: theirs.at(-1) ?? null, theirFirst: theirs[0] ?? null, theirPrev: theirs.at(-2) ?? null };
    let m: Move = enforceGuards(side, lim, pub, decide(side, lim, pub, side === "buyer" ? buyer : seller));
    if (stubborn && side === "buyer" && round) m = { action: "offer", priceCents: said.buyer[0], tactic: "stubborn" };
    if (m.action !== "offer") return { said, end: m };
    mine.push(m.priceCents);
  }
  return { said, end: null };
}

describe("how long agents talk", () => {
  it("keeps moving to the end when the sides start apart, without repeating a price", () => {
    for (const limit of [66000, 70700]) {
      const { said, end } = talk(80000, 72617, limit);
      expect(end?.action).toBe("reject");
      expect(said.buyer.length + said.seller.length).toBeGreaterThanOrEqual(12);
      for (const s of [said.buyer, said.seller]) expect(new Set(s).size).toBe(s.length);
      expect(Math.max(...said.buyer)).toBeLessThanOrEqual(limit);
      expect(Math.min(...said.seller)).toBeGreaterThanOrEqual(72617);
    }
  });
  it("always ends, inside both limits, whatever the prices", () => {
    const styles: Strategy[] = ["quick", "balanced", "patient", "aggressive", "deadline", "max_price"];
    for (let i = 0; i < 2000; i++) {
      const ask = 1000 + Math.floor(Math.random() * 200000), floor = Math.round(ask * (0.5 + Math.random() * 0.5)), limit = Math.round(ask * (0.4 + Math.random() * 0.8));
      const { said, end } = talk(ask, floor, limit, styles[i % 6], styles[Math.floor(i / 6) % 6]);
      expect(end).not.toBeNull();
      for (const p of said.buyer) expect(p).toBeLessThanOrEqual(limit);
      for (const p of said.seller) expect(p).toBeGreaterThanOrEqual(floor);
      if (end!.action === "accept") { expect(limit).toBeGreaterThanOrEqual(floor); expect(end!.priceCents).toBeGreaterThanOrEqual(floor); expect(end!.priceCents).toBeLessThanOrEqual(limit); }
    }
  });
  it("doesn't hand its floor to someone who only repeats a low offer", () => {
    expect(Math.min(...talk(40000, 30000, 39000, "balanced", "max_price", true).said.seller)).toBeGreaterThan(33000);
  });
});

describe("keeping the AI patient", () => {
  const lim = { limitCents: 70000, targetCents: 64000 }, pub: PublicState = { askCents: 80000, marketCents: null, round: 4, maxRounds: TALK_ROUNDS, myLast: 65000, theirLast: 79000 };
  const rules = decide("buyer", lim, pub, "balanced");
  it("ignores walking away early or giving everything at once", () => {
    expect(rules.action).toBe("offer");
    expect(steady("buyer", lim, pub, rules, { action: "reject", tactic: "ai" })).toBe(rules);
    expect(steady("buyer", lim, pub, rules, { action: "offer", priceCents: 70000, tactic: "ai" })).toBe(rules);
    expect(steady("buyer", lim, pub, rules, { action: "offer", priceCents: 65000, tactic: "ai" })).toBe(rules);
  });
  it("lets it pick a price inside the band", () => {
    const [lo, hi] = offerBand("buyer", lim, pub, rules)!;
    for (const priceCents of [lo, hi]) expect(steady("buyer", lim, pub, rules, { action: "offer", priceCents, tactic: "ai" })).toMatchObject({ priceCents });
  });
});

describe("talking about something that already exists", () => {
  it("knows a retry, a new limit and a named mission from a new search", () => {
    for (const [t, change] of [["re try negotiating the listing you just did", "retry"], ["try again", "retry"], ["negotiate with them again", "retry"], ["raise the budget to $750", "set_limit"], ["the macbook mission", "look"]] as const) expect(interpretRules(t)).toMatchObject({ intent: "mission", mission_change: change });
    expect(interpretRules("raise the budget to $750").max_cents).toBe(75000);
    for (const t of ["find me a macbook under $700", "find me a desk set, budget $300", "I need a push mower for under $200"]) expect(interpretRules(t).intent).toBe("buy");
  });
  it("never lets a model turn a retry into a new search", () => {
    const text = "re try negotiating the listing you just did", rules = interpretRules(text);
    expect(reconcile(text, { ...rules, intent: "buy", mission_change: null }, rules)).toMatchObject({ intent: "mission", mission_change: "retry" });
  });
  it("never lets a new request change an old mission's limit", () => {
    const text = "find me a macbook air for $750", rules = interpretRules(text);
    expect(reconcile(text, { ...rules, intent: "mission", mission_change: "set_limit", product: null }, rules)).toMatchObject({ intent: "buy", mission_change: null, product: rules.product });
  });
  it("doesn't let a model add a model number nobody typed", () => {
    const text = "find me a macbook air for $750", rules = interpretRules(text);
    expect(reconcile(text, { ...rules, product_key: "macbook-air-m4-13" }, rules).product_key).toBe(rules.product_key);
    expect(reconcile("macbook air m4 for $750", { ...rules, product_key: "macbook-air-m4-13" }, rules).product_key).toBe("macbook-air-m4-13");
  });
  it("asks which one when two fit equally", () => {
    const m = [{ title: 'MacBook Air 13" M4' }, { title: "MacBook Air" }];
    expect(bestNamed("pause the macbook mission", m)).toHaveLength(2);
    expect(bestNamed("pause the m4 macbook", m)).toEqual([m[0]]);
    expect(bestNamed("pause it", m)).toEqual([]);
  });
  it("spots a second mission for the same thing", () => {
    expect(sameThing({ product: "a macbook air", product_key: null }, { title: "MacBook Air", params: {} })).toBe(true);
    expect(sameThing({ product: "MacBook Air 13 M4", product_key: "macbook-air-m4-13" }, { title: "MacBook Air", params: {} })).toBe(true);
    expect(sameThing({ product: "macbook air case", product_key: null }, { title: "MacBook Air", params: {} })).toBe(false);
    expect(sameThing({ product: "road bike", product_key: null }, { title: "MacBook Air", params: {} })).toBe(false);
  });
  it("says where the last talks stopped", () => {
    expect(searchLine({ title: "MacBook Air", budgetCents: 70000, started: true, paused: false, talks: [], fits: [], othersListed: 1, lastTry: { theirs: 72700, mine: 66000, gap: { totalCents: 77100, overCents: 7100 } } })).toMatch(/\$727.*\$660.*\$771 all-in, \$71 over/);
  });
});
