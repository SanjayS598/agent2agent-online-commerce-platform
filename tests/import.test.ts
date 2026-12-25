import { describe, expect, it } from "vitest";
import { parseCsv, plainText, readCondition, readListings, readPrice, TEMPLATE } from "@/lib/import";
import { fits, wanted } from "@/lib/fit";

describe("reading a file of listings", () => {
  it("handles quotes, line breaks and other separators", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\n')).toEqual([["a", "b"], ['x, "y"', "1\n2"]]);
    expect(parseCsv("a;b\n1,5;2")).toEqual([["a", "b"], ["1,5", "2"]]); expect(parseCsv("a\tb\n1\t2")[1]).toEqual(["1", "2"]);
  });
  it.each([["$1,234.50", 123450], ["1234.5 USD", 123450], ["1.234,50", 123450], ["400", 40000], ["1,200", 120000], ["$0.99", 99], ["free", null], ["", null], ["0", null], ["-5", null]])("price %s", (s, c) => expect(readPrice(s)).toBe(c));
  it.each([["Used", "good"], ["Pre-owned", "good"], ["New with tags", "new"], ["Brand New", "new"], ["New (Other)", "new"], ["Open box", "like_new"], ["Like New", "like_new"], ["Used - Acceptable", "fair"], ["For parts or not working", "poor"], ["3000", "good"], ["Certified - Refurbished", "like_new"], ["", null], ["???", null]])("condition %s", (s, c) => expect(readCondition(s)).toBe(c));
  it("keeps only the words of a web page", () => expect(plainText('<style>b{}</style><script>alert(1)</script><p>Works&nbsp;well</p><div onclick="x">5 &lt; 6 &amp; clean</div>')).toBe("Works well\n5 < 6 & clean"));
  it("reads an eBay style report, and says what it left out", () => {
    const r = readListings(["Item number,Title,Variation details,Custom label (SKU),Available quantity,Format,Currency,Start price,Current price,eBay category 1 name,Condition",
      "1,Sony WH-1000XM5 Headphones,,,1,FIXED_PRICE,USD,,248.00,Headphones,Used", "2,Rare coin,,,1,AUCTION,USD,1.00,5.00,Coins,Used", "3,Vintage lamp,,,0,FIXED_PRICE,USD,,20.00,Lamps,Used", "4,Desk chair,,,4,FIXED_PRICE,USD,,90.00,Chairs,New", "5,Kettle,,,1,FIXED_PRICE,GBP,,30.00,Kitchen,Used", "1,Sony WH-1000XM5 Headphones,,,1,FIXED_PRICE,USD,,248.00,Headphones,Used"].join("\n"));
    expect(r.problem).toBeNull(); expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ title: "Sony WH-1000XM5 Headphones", priceCents: 24800, condition: "good", category: "audio" }); expect(r.items[1]).toMatchObject({ category: "furniture", condition: "new" }); expect(r.items[1].note).toMatch(/You have 4/);
    expect(r.skipped.map((s) => s.why)).toEqual(["It's an auction", "None left", "It isn't priced in US dollars", "It's in the file twice"]);
  });
  it("leaves blanks to fill in rather than guessing", () => expect(readListings("Title,Price,Condition\nMystery box,,").items[0]).toMatchObject({ priceCents: null, condition: null, category: null }));
  it("finds headings under a few lines of information", () => expect(readListings("My shop export\nDate,2026-12-25\nItem Title,Asking Price\nRoad bike,300").items[0]).toMatchObject({ title: "Road bike", priceCents: 30000, category: "bikes" }));
  it("explains files it can't use", () => { expect(readListings("").problem).toMatch(/empty/); expect(readListings("a,b\n1,2").problem).toMatch(/Title and Price/); expect(readListings("Title,Price\n").problem).toMatch(/no listings/); });
  it("reads its own template", () => expect(readListings(TEMPLATE).items[0]).toMatchObject({ title: "Herman Miller Aeron, size B", priceCents: 40000, condition: "good", category: "furniture", brand: "Herman Miller" }));
});

describe("whether a listing is the thing searched for", () => {
  it.each([["Sony WH-1000XM5", "Sony WH1000XM5 Noise Cancelling Headphones Black"], ["find me a PS5 under $400", "Sony PlayStation 5 Slim Disc 1TB"], ["a Fender Telecaster", "Fender Player Telecaster 2021 Butterscotch"], ["MacBook Air M4 13", "Apple MacBook Air 13.6-inch M4 16GB 256GB"], ["PS5 controller charger", "PlayStation 5 DualSense Controller Charger"], ["Boss PS-5", "Boss PS-5 Super Shifter"]])("%s takes %s", (q, t) => expect(fits(q, t)).toBe(true));
  it.each([["Sony WH-1000XM5", "Sony WH-1000XM4 Headphones"], ["Sony WH-1000XM5", "Replacement ear pads for Sony WH-1000XM5"], ["PS5", "Sony PlayStation 4 Pro"], ["PS5", "PlayStation 5 console empty box"], ["iPhone 15", "iPhone 14 Pro 128GB"], ["standing desk", "Desk lamp"], ["", "Anything"], ["PS5", "Boss PS-5 Super Shifter"]])("%s refuses %s", (q, t) => expect(fits(q, t)).toBe(false));
  it("drops prices and filler", () => expect(wanted("find me a used road bike under $1,200")).toEqual(["road", "bike"]));
});
