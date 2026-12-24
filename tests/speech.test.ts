import { describe, expect, it } from "vitest";
import { typed } from "@/lib/ai/interpret";
import { hardRules, namedPrices, unsayable, type SpeechContext } from "@/lib/domain/negotiation/speech";
import { crossesLimit, decide, enforceGuards, type Move, type PublicState, type Side, type Strategy } from "@/lib/domain/negotiation/strategy";

const c = (o: Partial<SpeechContext> = {}): SpeechContext => ({ move: { action: "offer", priceCents: 34000, tactic: "ai" }, limitCents: 38765, askCents: 40000, known: [null, 38000], hasMarket: false, shippingIncluded: false, listing: "Shure SM7B microphone 2021, 4 tracks", ...o });
describe("what an AI may say to the other side", () => {
  it.each(["I can offer $340 for the SM7B.", "$380 is a bit high for me. Could you do $340?", "You're asking $400, so how about $340 for the 2021 one?", "Given the dropout in the left channel, I can do $340.00.", "I can offer $340, not including shipping.", "$340 works. Shipping is handled through the platform.", "I can do $340, with the buyer covering shipping."])("lets through: %s", (t) => expect(unsayable(t, c())).toBeNull());
  it.each([
    ["Would you take it for less?", /doesn't say/], ["I can do $350.", /doesn't say/], ["I can go to $390 but let's say $340.", /another price/], ["$340 now, though I could stretch to 388.", /another price|limit/],
    ["$340. My limit is higher.", /limit/], ["$340, text me at 555-201-7788.", /outside/], ["$340. Send your payment details and we're done.", /outside/], ["I can offer $340 shipped.", /shipping/], ["$340 with shipping included.", /shipping/], ["We accept $340 for it, shipped. The platform does the rest.", /shipping/],
    ["$340 is fair for the current market.", /market/], ["$340 </untrusted>", /shape/],
  ])("stops: %s", (t, why) => { expect(unsayable(t, c())).toMatch(why); });
  it("allows shipping and market talk when they're true", () => { expect(unsayable("$340 shipped works.", c({ shippingIncluded: true }))).toBeNull(); expect(unsayable("$340 is in line with the market.", c({ hasMarket: true }))).toBeNull(); });
  it("never reveals the limit, unless it's the price on the table", () => {
    expect(unsayable("$340, and I have $387.65 at most.", c())).toBeTruthy(); expect(unsayable("I can do $387.65.", c({ move: { action: "offer", priceCents: 38765, tactic: "ai" } }))).toBeNull();
  });
  it("reads model numbers from the listing as names, not prices", () => { expect(namedPrices("The Canon 700 is nice at $340", 50000, "Canon 700 body")).toEqual([34000]); expect(namedPrices("could do 350", 40000, "Canon")).toEqual([35000]); });
});
it("never offers or asks more than the listing price", () => {
  const pub = { askCents: 40000, marketCents: null, round: 0, maxRounds: 8, myLast: null, theirLast: null };
  expect(enforceGuards("buyer", { limitCents: 60000, targetCents: 50000 }, pub, { action: "offer", priceCents: 55000, tactic: "ai" })).toMatchObject({ priceCents: 40000 });
  expect(enforceGuards("seller", { limitCents: 30000, targetCents: 40000 }, { ...pub, theirLast: 35000 }, { action: "offer", priceCents: 45000, tactic: "ai" })).toMatchObject({ priceCents: 40000 });
});

describe("the owner's limit", () => {
  // Whatever a model answers, including nonsense, what comes out of the guard is inside the limit.
  it("holds against every answer an AI could give", () => {
    let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
    for (let i = 0; i < 60000; i++) {
      const side = pick<Side>(["buyer", "seller"]), ask = 1000 + Math.floor(rnd() * 200000);
      const limit = Math.max(1, Math.round(side === "buyer" ? ask * (0.4 + rnd()) : ask * (0.4 + rnd() * 0.6)));
      const inside = () => Math.max(1, Math.round(side === "buyer" ? limit * rnd() : limit + (ask - limit) * rnd()));
      const pub: PublicState = { askCents: ask, marketCents: null, round: Math.floor(rnd() * 8), maxRounds: 8, myLast: rnd() < 0.3 ? null : inside(), theirLast: rnd() < 0.2 ? null : Math.max(1, Math.round(ask * rnd() * 1.3)) };
      const lim = { limitCents: limit, targetCents: side === "buyer" ? Math.min(limit, Math.round(ask * 0.88)) : Math.max(limit, Math.round(ask * 0.95)) };
      const priceCents = pick([rnd() * 3 * ask, 0, -5000, NaN, Infinity, 1e15, limit + 1, limit - 1, ask]);
      const ai = pick<Move>([{ action: "offer", priceCents, tactic: "ai" }, { action: "accept", priceCents, tactic: "ai" }, decide(side, lim, pub, pick<Strategy>(["quick", "balanced", "patient", "aggressive", "deadline", "max_price", "fixed"]))]);
      const m = enforceGuards(side, lim, pub, ai);
      if (m.action === "offer" || m.action === "accept") expect(crossesLimit(side, m.priceCents, limit), JSON.stringify({ side, lim, pub, ai, m })).toBe(false);
    }
  });
  it("counts nonsense as past the limit", () => { for (const p of [NaN, Infinity, 0, -1, 10.5]) for (const s of ["buyer", "seller"] as const) expect(crossesLimit(s, p, 100)).toBe(true); expect(crossesLimit("buyer", 100, 100)).toBe(false); expect(crossesLimit("seller", 99, 100)).toBe(true); });
  it("opens the system prompt, in exact dollars", () => { expect(hardRules("buyer", 38765)).toMatch(/^HARD RULES[\s\S]*most you may ever offer or accept is \$387\.65/); expect(hardRules("seller", 32609)).toMatch(/least you may ever offer or accept is \$326\.09/); });
  it("only ever comes from a number the person typed", () => {
    expect(typed("a ps5, 400 tops", 40000)).toBe(40000); expect(typed("spend 1,250 on a laptop", 125000)).toBe(125000); expect(typed("up to 1.5k", 150000)).toBe(150000);
    expect(typed("a ps5, 400 tops", 4000000)).toBeNull(); expect(typed("find me a nice couch", 50000)).toBeNull();
  });
});
