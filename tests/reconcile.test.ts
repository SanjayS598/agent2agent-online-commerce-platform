import { describe, expect, it } from "vitest";
import { type Command, interpretRules, reconcile } from "@/lib/ai/interpret";
const run = (text: string, ai: Partial<Command>) => { const rules = interpretRules(text); return reconcile(text, { ...rules, ...ai }, rules); };

describe("what the AI answers, checked against what exists", () => {
  it("never passes on a category that doesn't exist", () => {
    expect(run("Find me a MacBook Air M4 under $800", { category: "laptop", product_key: "macbook-air-m4-13" }).category).toBe("laptops");
    expect(run("get me a zorble under $20", { product: "zorble", category: "Miscellaneous Gadgets" }).category).toBeNull();
    expect(run("get me a zorble under $20", { product: "zorble", category: "home" }).category).toBe("home");
  });
  it("keeps only specs listings have, with numbers the person typed", () => {
    expect(run("Find me a MacBook Air M4 under $800", { required_specs: { model: "Air", chip: "M4", ram_gb: 16, color: "silver" } }).required_specs).toEqual({ chip: "Apple M4" });
    expect(run("a laptop with 16 gigs of memory under $800", { required_specs: { ram_gb: "16" } }).required_specs).toEqual({ ram_gb: 16 });
  });
  it("drops dates that aren't dates or have passed", () => {
    for (const d of ["next Friday", "2020-01-01", ""]) expect(run("find me a bike under $300", { deadline_iso: d }).deadline_iso).toBeNull();
    expect(run("find me a bike under $300", { deadline_iso: "2999-01-01" }).deadline_iso).toBe("2999-01-01T00:00:00.000Z");
  });
});
