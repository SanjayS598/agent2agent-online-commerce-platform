import { describe, expect, it } from "vitest";
import { decide, enforceGuards, leaksLimit, type Move, type PublicState, type Side } from "@/lib/domain/negotiation/strategy";

function simulate(buyer: { limit: number; target: number }, seller: { limit: number; target: number }, ask: number, maxRounds = 10, market: number | null = null) {
  let bLast: number | null = null, sLast: number | null = null;
  const log: { side: Side; move: Move }[] = [];
  let side: Side = "buyer";
  for (let round = 0; round < maxRounds; round++) {
    const me = side === "buyer" ? buyer : seller;
    const pub: PublicState = { askCents: ask, marketCents: market, round, maxRounds, myLast: side === "buyer" ? bLast : sLast, theirLast: side === "buyer" ? sLast : bLast };
    if (side === "seller" && sLast === null) pub.myLast = null;
    let move = decide(side, { limitCents: me.limit, targetCents: me.target }, pub, "balanced");
    move = enforceGuards(side, { limitCents: me.limit, targetCents: me.target }, pub, move);
    log.push({ side, move });
    if (move.action === "accept") return { deal: move.priceCents, log };
    if (move.action !== "offer") return { deal: null, log };
    if (side === "buyer") bLast = move.priceCents; else sLast = move.priceCents;
    side = side === "buyer" ? "seller" : "buyer";
  }
  return { deal: null, log };
}

describe("negotiation strategy", () => {
  it("reaches a deal inside the zone of agreement (MVP scenario: ask $800, floor $700, budget $800)", () => {
    const r = simulate({ limit: 80000, target: 72000 }, { limit: 70000, target: 80000 }, 80000, 10, 76000);
    expect(r.deal).not.toBeNull();
    expect(r.deal!).toBeGreaterThanOrEqual(70000);
    expect(r.deal!).toBeLessThanOrEqual(80000);
  });

  it("never agrees outside either party's confidential limit", () => {
    for (let i = 0; i < 300; i++) {
      const ask = 20000 + Math.floor(Math.random() * 100000);
      const sFloor = Math.round(ask * (0.6 + Math.random() * 0.4));
      const bMax = Math.round(ask * (0.5 + Math.random() * 0.7));
      const r = simulate({ limit: bMax, target: Math.round(bMax * 0.9) }, { limit: sFloor, target: ask }, ask, 4 + Math.floor(Math.random() * 8));
      if (r.deal !== null) {
        expect(r.deal).toBeLessThanOrEqual(bMax);
        expect(r.deal).toBeGreaterThanOrEqual(sFloor);
      }
      // offers never cross limits either
      for (const { side, move } of r.log) {
        if (move.action === "offer") {
          if (side === "buyer") expect(move.priceCents).toBeLessThanOrEqual(bMax);
          else expect(move.priceCents).toBeGreaterThanOrEqual(sFloor);
        }
      }
    }
  });

  it("walks away when there is no zone of agreement", () => {
    const r = simulate({ limit: 50000, target: 45000 }, { limit: 70000, target: 80000 }, 80000, 8);
    expect(r.deal).toBeNull();
  });

  it("guards clamp an LLM suggestion that would breach the buyer's budget", () => {
    const pub: PublicState = { askCents: 80000, marketCents: null, round: 2, maxRounds: 8, myLast: 70000, theirLast: 78000 };
    const m = enforceGuards("buyer", { limitCents: 75000, targetCents: 72000 }, pub, { action: "offer", priceCents: 90000, tactic: "llm" });
    expect(m.action).toBe("offer");
    expect((m as { priceCents: number }).priceCents).toBe(75000);
  });

  it("guards refuse to accept a counteroffer above the buyer's limit", () => {
    const pub: PublicState = { askCents: 80000, marketCents: null, round: 3, maxRounds: 8, myLast: 70000, theirLast: 78000 };
    const m = enforceGuards("buyer", { limitCents: 75000, targetCents: 72000 }, pub, { action: "accept", priceCents: 78000, tactic: "llm" });
    expect(m.action).toBe("offer");
  });

  it("guards never let a seller go below its floor or regress", () => {
    const pub: PublicState = { askCents: 80000, marketCents: null, round: 3, maxRounds: 8, myLast: 76000, theirLast: 65000 };
    const m = enforceGuards("seller", { limitCents: 70000, targetCents: 80000 }, pub, { action: "offer", priceCents: 60000, tactic: "llm" });
    expect((m as { priceCents: number }).priceCents).toBe(70000);
    const m2 = enforceGuards("seller", { limitCents: 70000, targetCents: 80000 }, pub, { action: "offer", priceCents: 79000, tactic: "llm" });
    expect((m2 as { priceCents: number }).priceCents).toBe(76000);
  });

  it("holds out when a better competing offer exists", () => {
    const pub: PublicState = { askCents: 80000, marketCents: null, round: 5, maxRounds: 10, myLast: 74000, theirLast: 75500, competingBest: 73000 };
    const m = decide("buyer", { limitCents: 80000, targetCents: 72000 }, pub, "balanced");
    expect(m.action).not.toBe("accept");
  });

  it("detects confidential limit leakage in free text", () => {
    expect(leaksLimit("I really can't go above $700.", 70000, 65000)).toBe(true);
    expect(leaksLimit("My maximum budget is tight.", 70000)).toBe(true);
    expect(leaksLimit("Would you take $650 with immediate payment?", 70000, 65000)).toBe(false);
    expect(leaksLimit("Final offer: $700.", 70000, 70000)).toBe(false);
  });
});
