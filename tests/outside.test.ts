import { describe, expect, it } from "vitest";
import { musicGear, fits, isSpare, plausibleFrom, rankOutside, searchText, wanted } from "@/lib/marketplaces/fit";
import { MAX_ROUNDS, nextMove, pricesIn, readReply, wording, wordingOk, type TalkState } from "@/lib/marketplaces/talk";
import { listingLink } from "@/lib/marketplaces/catalog";
import { wantsFrom } from "@/lib/recs/wants";
import { leaksLimit } from "@/lib/domain/negotiation/strategy";
import { evaluatePurchase } from "@/lib/domain/transactions";

describe("whether a listing elsewhere is the thing", () => {
  it.each([
    ["Sony WH-1000XM5 Wireless Headphones", "Sony WH1000XM5 Noise Cancelling Headphones Black"],
    ["find me a PS5 under $400", "Sony PlayStation 5 Slim Disc 1TB"],
    ["Bose 700", "Bose Headphones 700 Wireless Noise Canceling with charging case"],
    ["a Fender Telecaster", "Fender Player Telecaster 2021 Butterscotch"],
    ["MacBook Air M4 13", "Apple MacBook Air 13.6-inch M4 16GB 256GB"],
    ["PS5 controller charger", "PlayStation 5 DualSense Controller Charger"],
  ])("%s takes %s", (q, t) => expect(fits(q, t)).toBe(true));
  it.each([
    ["Sony WH-1000XM5", "Sony WH-1000XM4 Headphones"], ["Sony WH-1000XM5", "Replacement ear pads for Sony WH-1000XM5"], ["Bose 700", "Earpads for Bose 700"],
    ["PS5", "Sony PlayStation 4 Pro"], ["PS5", "PlayStation 5 console empty box"], ["Fender Telecaster", "Fender Stratocaster"], ["iPhone 15", "iPhone 14 Pro 128GB"],
    ["standing desk", "Desk lamp"], ["", "Anything"], ["Technics SL-1200", "Technics SL-1200 dust cover"], ["Fender Telecaster", "Fender Vintage Telecaster Control Plate, 2-Hole (Chrome)"], ["Fender Telecaster", "Fender Telecaster Cutting Board"], ["PS5", "Boss PS-5 Super Shifter"], ["PS5", "Maxon PS5 w/ Power supply Guitar Multi Effect"], ["Bose QuietComfort Ultra Headphones", "Bose QuietComfort Ultra Earbuds"], ["Fender Telecaster", "Stackpole FENDER TELECASTER 250K POTENTIOMETER 1964"],
  ])("%s refuses %s", (q, t) => expect(fits(q, t)).toBe(false));
  it("uses the site's own heading for spares, unless spares are wanted", () => {
    expect(isSpare("Parts / Knobs", "Fender Telecaster")).toBe(true); expect(isSpare("Electric Guitars / Solid Body", "Fender Telecaster")).toBe(false); expect(isSpare("Parts / Knobs", "Telecaster knobs")).toBe(false);
    expect(plausibleFrom({ budgetCents: 90000 })).toBe(18000); expect(plausibleFrom({ usualCents: 40000, budgetCents: 90000 })).toBe(10000); expect(plausibleFrom({})).toBe(0);
  });
  it("searches for the thing, not the sentence", () => {
    expect(searchText("find me a PS5 under $400")).toBe("playstation 5"); expect(searchText("Sony WH-1000XM5")).toBe("sony wh-1000xm5"); expect(fits("Boss PS-5", "Boss PS-5 Super Shifter")).toBe(true);
  });
  it("drops prices and filler", () => expect(wanted("find me a used road bike under $1,200")).toEqual(["road", "bike"]));
  it("ranks by what arrives at the door", () => {
    const o = (priceCents: number, shippingCents: number | null, takesOffers = false, sellerRating: number | null = 99) => ({ priceCents, shippingCents, takesOffers, sellerRating });
    expect(rankOutside([o(10000, 3000), o(11000, 0)])[0].priceCents).toBe(11000); expect(rankOutside([o(10000, 0), o(10400, 0, true)])[0].takesOffers).toBe(true); expect(rankOutside([o(10000, 0, false, 80), o(10500, 0)])[0].priceCents).toBe(10500);
  });
});

describe("reading what came back", () => {
  const s = { askCents: 30000, myLast: 24000 };
  it.each([
    ["I could do $270", 27000], ["can't do 240, how about 265?", 26500], ["$1,200 is what I want lol, no, 280", 28000], ["275 and it's yours", 27500], ["Pick up at 6:30pm for 260", 26000], ["280.50 shipped", 28050],
  ])("%s", (t, cents) => expect(readReply(t, s)).toEqual({ kind: "price", cents }));
  it.each([["Yes, deal!", "yes"], ["ok sounds good", "yes"], ["240 works", "yes"], ["No thanks", "no"], ["too low", "no"], ["Price is firm", "firm"], ["Sorry it's sold", "gone"], ["no longer available", "gone"], ["Do you live nearby?", "question"], ["hello", "unclear"]])("%s", (t, kind) => expect(readReply(t, s).kind).toBe(kind));
  it("doesn't take sizes, times or phone numbers for prices", () => expect(pricesIn("13 inch, 256GB, call 555-201-3344 at 10am, 2 years old", 30000)).toEqual([]));
});

const talk = (o: Partial<TalkState> = {}): TalkState => ({ side: "buyer", askCents: 30000, round: 0, myLast: null, theirLast: null, limits: { limitCents: 27000, targetCents: 24000 }, strategy: "balanced", ...o });
describe("the agent's moves elsewhere", () => {
  it("opens below the asking price", () => { const m = nextMove(talk(), null)!; expect(m.action).toBe("offer"); expect(m.priceCents!).toBeLessThanOrEqual(24000); });
  it("takes a yes at the price it offered", () => expect(nextMove(talk({ round: 2, myLast: 24000 }), { kind: "yes" })).toMatchObject({ action: "accept", priceCents: 24000 }));
  it("answers a question with words, not a number", () => expect(nextMove(talk({ round: 2, myLast: 24000 }), { kind: "question" })).toBeNull());
  it("leaves when it's gone, or firm above the limit", () => { expect(nextMove(talk({ round: 1, myLast: 24000 }), { kind: "gone" })!.action).toBe("end"); expect(nextMove(talk({ round: 1, myLast: 24000 }), { kind: "firm" })!.action).toBe("end"); });
  it("pays a firm price that's inside the limit", () => expect(nextMove(talk({ round: 1, myLast: 24000, limits: { limitCents: 31000, targetCents: 26000 } }), { kind: "firm" })).toMatchObject({ action: "accept", priceCents: 30000 }));

  // Every strategy, both sides, against stubborn and generous people: money rules must hold on every single move.
  it("never crosses the limit, goes backwards, repeats itself or runs forever", () => {
    let n = 0;
    for (const side of ["buyer", "seller"] as const) for (const strategy of ["quick", "balanced", "patient", "aggressive", "deadline", "fixed", "max_price"] as const) for (const limit of side === "buyer" ? [15000, 24000, 29900, 36000, 60000] : [30000, 27000, 20000, 9000]) for (let seed = 0; seed < 40; seed++) {
      let r = seed * 7919 + 13; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
      let s = talk({ side, strategy, limits: { limitCents: limit, targetCents: side === "buyer" ? Math.min(limit, 24000) : Math.max(limit, 28500) }, ...(side === "seller" ? { round: 1 } : {}) });
      let m = nextMove(s, side === "buyer" ? null : { kind: "price", cents: 16000 }), turns = 0;
      while (m && m.action === "offer") {
        n++; turns++;
        const p = m.priceCents!;
        expect(side === "buyer" ? p <= limit : p >= limit).toBe(true);
        if (m.theirLast !== null) expect(side === "buyer" ? p < m.theirLast : p > m.theirLast).toBe(true);
        if (s.myLast !== null) expect(side === "buyer" ? p > s.myLast : p < s.myLast).toBe(true);
        expect(turns).toBeLessThanOrEqual(MAX_ROUNDS);
        expect(leaksLimit(wording(side, m, s.myLast === null), limit, p)).toBe(false);
        s = { ...s, myLast: p, theirLast: m.theirLast, round: Math.min(MAX_ROUNDS, s.round + 2) };
        m = nextMove(s, rnd() < 0.5 ? { kind: "no" } : { kind: "price", cents: Math.round(16000 + rnd() * 14000) });
      }
      if (m?.action === "accept") expect(side === "buyer" ? m.priceCents! <= limit : m.priceCents! >= limit).toBe(true);
    }
    expect(n).toBeGreaterThan(1000);
  });
  it("counters a buyer's first offer under the asking price, never under the minimum", () => {
    const s = talk({ side: "seller", limits: { limitCents: 23529, targetCents: 28500 } });
    expect(nextMove(s, { kind: "price", cents: 18000 })).toMatchObject({ action: "offer", priceCents: 28500 });
    expect(nextMove({ ...s, limits: { limitCents: 30000, targetCents: 30000 } }, { kind: "price", cents: 18000 })!.priceCents).toBe(30000);
  });
  it("never bids past what they'd already take", () => {
    const s = talk({ askCents: 45000, round: 2, myLast: 38000, limits: { limitCents: 82884, targetCents: 39600 } });
    for (const cents of [43700, 41000, 38500]) { const m = nextMove(s, { kind: "price", cents })!; expect(m.priceCents!).toBeLessThanOrEqual(cents); }
    expect(nextMove(s, { kind: "no" })!.priceCents!).toBeLessThanOrEqual(45000);
  });
  it("throws out wording that names another price, a link, or no price", () => {
    const m = { action: "offer" as const, priceCents: 24000, tactic: "x", theirLast: 28000 };
    expect(wordingOk("Would you take $240?", m, 30000, 28000)).toBe(true); expect(wordingOk("I know you said $280, could you do $240?", m, 30000, 28000)).toBe(true);
    for (const t of ["I can go to $270 but would you do $240?", "Would you take less?", "Pay me at https://x.test $240"]) expect(wordingOk(t, m, 30000, 28000)).toBe(false);
  });
});

describe("what someone wants", () => {
  const base = { missions: [], searches: [], wishlist: [], liked: [], interests: [], categories: [], brands: [], maxCents: 50000, catalog: [{ key: "xm5", title: "Sony WH-1000XM5", category: "audio", brand: "Sony" }, { key: "qc", title: "Bose QC Ultra", category: "audio", brand: "Bose" }, { key: "ps5", title: "PlayStation 5", category: "gaming", brand: "Sony" }] };
  it("puts open missions first and never repeats", () => expect(wantsFrom({ ...base, missions: [{ title: "Find me a PS5", productKey: "ps5", budgetCents: 40000 }], searches: [{ query: "ps5", productKey: "ps5" }, { query: "find me a road bike", productKey: null }] })).toEqual([{ text: "PlayStation 5", productKey: "ps5", maxCents: 40000, why: "Your agent is looking for this", budgeted: true }, { text: "road bike", productKey: null, maxCents: 50000, why: "You searched for this" }]));
  it("splits interests and falls back to categories, favourite brands first", () => { expect(wantsFrom({ ...base, interests: ["A standing desk, vintage film cameras"] }).map((w) => w.text)).toEqual(["standing desk", "vintage film cameras"]); expect(wantsFrom({ ...base, categories: ["audio", "gaming"], brands: ["bose"] }).map((w) => w.productKey)).toEqual(["qc", "ps5", "xm5"]); });
});

it("asks before buying here while an offer elsewhere could still be accepted", () => {
  const perms = { restricted_categories: [], auto_purchase_enabled: true, auto_purchase_categories: [], min_seller_reputation: 0, max_per_transaction_cents: 1e6, approval_threshold_cents: 0, max_shipping_cents: 1e6 } as never;
  const p = { autonomy: "autonomous" as const, perms, category: "audio", totalCents: 100, shippingCents: 0 };
  expect(evaluatePurchase(p).mode).toBe("autonomous"); expect(evaluatePurchase({ ...p, offerOutOn: "Reverb" }).mode).toBe("approval");
});

describe("asking the right marketplace", () => {
  it("never asks a music site for something else", () => { for (const q of ["iphone", "iPhones under $500", "iPhone 15 Pro", "ps5", "Apple iPad Air", "road bike", "standing desk", "macbook air m4", "nintendo switch"]) expect(musicGear(q), q).toBe("no"); });
  it("asks for music and audio gear", () => { for (const q of ["guitar", "electric guitars", "Fender Stratocaster", "Sony WH-1000XM5", "headphones", "dj mixer", "Shure SM7B microphone", "studio monitors"]) expect(musicGear(q), q).toBe("yes"); });
  it("isn't sure about a bare model name", () => expect(musicGear("Prophet Rev2")).toBe("maybe"));
  it("knows an iPhone from things made for one", () => {
    for (const t of ["Bowers and Wilkins iphone Speaker Dock", "Sonoma Wire Works iPhone GuitarJack Interface", "iPhone 15 Wireless Lavalier Microphone", "EVH Frankenstein iPhone 6 Plus Case", "Apple iPhone 15 Plus Silicone Case"]) expect(fits("iphone", t), t).toBe(false);
    for (const t of ["Apple iPhone 15 128GB Unlocked", "iPhone 13 Pro Max with speaker dock", "Apple iPhone 15 Plus 128GB", "iPhone 14 and charger"]) expect(fits("iphone", t), t).toBe(true);
    expect(fits("iphone speaker dock", "Bowers and Wilkins iphone Speaker Dock")).toBe(true);
  });
});

describe("a pasted listing link", () => {
  it.each([
    ["https://www.facebook.com/marketplace/item/1234567890123/?ref=search&tracking=x", "facebook", "1234567890123"], ["https://m.facebook.com/marketplace/item/1234567890123", "facebook", "1234567890123"], ["https://www.ebay.com/itm/Some-Title/256123456789?hash=a", "ebay", "256123456789"], ["https://www.ebay.com/itm/256123456789", "ebay", "256123456789"],
    ["https://austin.craigslist.org/fuo/d/austin-aeron-chair/7712345678.html", "craigslist", "austin.craigslist.org/fuo/d/austin-aeron-chair/7712345678.html"], ["https://reverb.com/item/94272846-1977-fender", "reverb", "94272846-1977-fender"],
  ])("%s", (u, id, ref) => { const l = listingLink(u)!; expect(l).toMatchObject({ id, ref }); expect(l.url).not.toContain("?"); });
  it.each(["", "facebook", "http://www.facebook.com/marketplace/item/1234567890", "https://www.facebook.com/marketplace/", "https://www.facebook.com/marketplace/austin", "https://www.facebook.com/marketplace/search/?query=x", "https://www.ebay.com/sch/i.html?_nkw=x", "https://www.ebay.com/", "https://evil.com/facebook.com/marketplace/item/123456789", "https://facebook.com.evil.com/marketplace/item/123456789", "https://notreverb.com/item/94272846", "javascript:alert(1)"])("refuses %s", (u) => expect(listingLink(u)).toBeNull());
});
