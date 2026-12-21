import { describe, expect, it } from "vitest";
import { buildProfile, collaborative, decay, diversify, explore, scoreCandidate, type Candidate, type Signal } from "@/lib/recs/score";

const now = Date.parse("2026-12-21T12:00:00Z");
const info = (k: string) => ({ "macbook-air-m2-13": { category: "laptops", brand: "Apple" }, "sony-wh1000xm5": { category: "audio", brand: "Sony" } } as Record<string, { category: string; brand: string }>)[k] ?? null;
const cand = (o: Partial<Candidate> & { id: string }): Candidate => ({
  title: "Item", category: "laptops", categoryName: "Laptops", brand: null, product_key: null, price_cents: 50000, published_at: new Date(now - 3 * 864e5).toISOString(),
  miles: null, sellerRep: 4.5, estimateCents: null, estimateConfidence: "none", demand: 0, ...o,
});
const sig = (kind: Signal["kind"], daysAgo: number, o: Partial<Signal> = {}): Signal => ({ kind, listing_id: null, product_key: null, category: null, brand: null, price_cents: null, query: null, created_at: new Date(now - daysAgo * 864e5).toISOString(), ...o });
const ctx = { budgetCents: null, radiusMiles: 15, localPref: "either" as const, cf: new Map<string, number>(), now };

describe("time decay", () => {
  it("halves every half-life", () => { expect(decay(0)).toBe(1); expect(decay(21 * 864e5)).toBeCloseTo(0.5); expect(decay(42 * 864e5)).toBeCloseTo(0.25); });
});

describe("taste profile", () => {
  it("combines declared interests with liked products", () => {
    const p = buildProfile([{ kind: "category", value: "audio" }, { kind: "liked_product", value: "macbook-air-m2-13" }], [], info, now);
    expect(p.category.get("audio")).toBe(1);
    expect(p.category.get("laptops")).toBeGreaterThan(0);
    expect(p.brand.get("apple")).toBeGreaterThan(0);
  });
  it("weights recent actions above old ones and remembers dismissals", () => {
    const p = buildProfile([], [sig("purchase", 1, { category: "audio" }), sig("purchase", 120, { category: "laptops" }), sig("dismiss", 1, { listing_id: "x", category: "phones" })], info, now);
    expect(p.category.get("audio")!).toBeGreaterThan(p.category.get("laptops")!);
    expect(p.category.get("phones")!).toBeLessThan(0);
    expect(p.dismissed.has("x")).toBe(true);
  });
  it("learns the price range the user engages with", () => {
    const p = buildProfile([], [sig("negotiate", 1, { price_cents: 80000 }), sig("view", 1, { price_cents: 90000 })], info, now);
    expect(Math.exp(p.price!.center)).toBeGreaterThan(70000);
  });
});

describe("scoring", () => {
  const profile = buildProfile([{ kind: "category", value: "laptops" }, { kind: "brand", value: "Apple" }], [], info, now);
  it("ranks a matching item above an unrelated one", () => {
    const a = scoreCandidate(cand({ id: "a", brand: "Apple" }), profile, ctx);
    const b = scoreCandidate(cand({ id: "b", category: "kitchen", categoryName: "Kitchen" }), profile, ctx);
    expect(a.score).toBeGreaterThan(b.score);
  });
  it("rewards a confident discount and explains it", () => {
    const deal = scoreCandidate(cand({ id: "d", category: "kitchen", categoryName: "Kitchen", price_cents: 40000, estimateCents: 50000, estimateConfidence: "high" }), profile, ctx);
    const full = scoreCandidate(cand({ id: "f", category: "kitchen", categoryName: "Kitchen", price_cents: 50000, estimateCents: 50000, estimateConfidence: "high" }), profile, ctx);
    expect(deal.score).toBeGreaterThan(full.score);
    expect(deal.reason).toBe("20% under market");
  });
  it("penalises items well over the user's per-purchase limit", () => {
    const over = scoreCandidate(cand({ id: "o", price_cents: 120000 }), profile, { ...ctx, budgetCents: 50000 });
    const under = scoreCandidate(cand({ id: "u", price_cents: 45000 }), profile, { ...ctx, budgetCents: 50000 });
    expect(under.score).toBeGreaterThan(over.score);
  });
  it("prefers nearby items within the pickup radius", () => {
    const near = scoreCandidate(cand({ id: "n", miles: 2 }), profile, ctx);
    const far = scoreCandidate(cand({ id: "f", miles: 300 }), profile, ctx);
    expect(near.parts.distance).toBeGreaterThan(far.parts.distance);
  });
});

describe("collaborative filtering", () => {
  it("suggests what similar users engaged with", () => {
    const cf = collaborative(new Set(["a", "b"]), new Map([["u1", new Set(["a", "b", "c"])], ["u2", new Set(["a", "d"])], ["u3", new Set(["z"])]]));
    expect(cf.get("c")).toBe(1);
    expect(cf.get("d")!).toBeGreaterThan(0);
    expect(cf.has("z")).toBe(false);
  });
});

describe("re-ranking", () => {
  const profile = buildProfile([{ kind: "category", value: "laptops" }], [], info, now);
  const items = [
    ...Array.from({ length: 5 }, (_, i) => scoreCandidate(cand({ id: `m${i}`, product_key: "macbook-air-m2-13" }), profile, ctx)),
    scoreCandidate(cand({ id: "h", product_key: "sony-wh1000xm5", category: "audio", categoryName: "Audio" }), profile, ctx),
    scoreCandidate(cand({ id: "k", category: "kitchen", categoryName: "Kitchen" }), profile, ctx),
  ];
  it("spreads the feed across products instead of repeating one", () => {
    const top = diversify(items, 3);
    expect(new Set(top.map((t) => t.c.product_key ?? t.c.id)).size).toBe(3);
  });
  it("reserves a slot for something outside the user's interests", () => {
    const laptopsOnly = items.slice(0, 3);
    const ranked = explore(laptopsOnly, items, profile, 3);
    expect(ranked[2].reason).toBe("Something new to try");
    expect(["audio", "kitchen"]).toContain(ranked[2].c.category);
    expect(ranked.slice(0, 2).every((r) => r.c.category === "laptops")).toBe(true);
  });
});

describe("exploration", () => {
  it("never adds a second listing of a product already in the feed", () => {
    const profile = buildProfile([{ kind: "category", value: "laptops" }], [], info, now);
    const ps = (id: string) => scoreCandidate(cand({ id, product_key: "ps5", category: "gaming", categoryName: "Gaming" }), profile, ctx);
    const feed = [scoreCandidate(cand({ id: "l1" }), profile, ctx), ps("p1"), scoreCandidate(cand({ id: "l2" }), profile, ctx)];
    const out = explore(feed, [...feed, ps("p2")], profile, 3);
    expect(out.filter((r) => r.c.product_key === "ps5").length).toBe(1);
  });
});
