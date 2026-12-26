import { describe, expect, it } from "vitest";
import { askedAbout, searchLine, type SearchFacts } from "@/lib/agent/chat";
const f = (o: Partial<SearchFacts> = {}): SearchFacts => ({ title: "MacBook Air", budgetCents: 80000, started: true, paused: false, talks: [], fits: [], othersListed: 0, ...o });
describe("asking how a search is going", () => {
  it("says there's nothing, and why", () => { expect(searchLine(f())).toMatch(/nothing yet.*Nobody else has anything listed/); expect(searchLine(f({ othersListed: 1 }))).toMatch(/1 item listed right now, and none/); });
  it("never claims to search when it can't", () => { expect(searchLine(f({ started: false }))).toMatch(/never started/); expect(searchLine(f({ paused: true }))).toMatch(/paused/); expect(searchLine(f({ paused: true }))).not.toMatch(/get to work/); });
  it("leads with talks, then finds", () => { expect(searchLine(f({ talks: [{ theirCents: 76000 }, { theirCents: 74000 }], fits: [{ priceCents: 1 }] }))).toMatch(/2 sellers.*\$740/); expect(searchLine(f({ fits: [{ priceCents: 79000 }] }))).toMatch(/found 1 that fits, at \$790/); });
  it("answers about the one they named", () => { const m = [{ title: 'MacBook Air 13" M4' }, { title: "Road bike" }]; expect(askedAbout("hows the mac search coming", m)).toEqual([m[0]]); expect(askedAbout("did you find any options yet?", m)).toEqual(m); });
});
