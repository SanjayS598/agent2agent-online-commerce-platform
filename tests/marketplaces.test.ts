import { beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { fitTitle, listingText, MARKETPLACES, postingUrl } from "@/lib/marketplaces/catalog";
import { EBAY_CONDITION, ebaySku, nextStep, suggestCondition } from "@/lib/marketplaces/rules";

describe("links to postings", () => {
  it("takes real listing links, including shares and subdomains", () => {
    expect(postingUrl("facebook", " https://www.facebook.com/marketplace/item/123/#x ")).toBe("https://www.facebook.com/marketplace/item/123/");
    expect(postingUrl("craigslist", "https://sfbay.craigslist.org/sfc/bik/d/a/1.html")).toBeTruthy();
  });
  it.each(["http://www.facebook.com/x", "https://facebook.com.evil.test/x", "https://notfacebook.com/x", "javascript:alert(1)", "https://facebook.com@evil.test/", "https://user:pw@facebook.com/x", "https://facebook.com:8443/x", "facebook.com/x", ""])("refuses %s", (u) => expect(postingUrl("facebook", u)).toBeNull());
  it("fills in searches safely", () => {
    for (const m of MARKETPLACES) if (m.search) { const u = new URL(m.search("desk & chair", 199.9)); expect(m.hosts.some((h) => u.hostname.endsWith(h))).toBe(true); expect([...u.searchParams.values()]).toContain("desk & chair"); }
  });
});

describe("the seller's words", () => {
  it("joins them without adding any", () => expect(listingText({ description: " Rides well. ", accessories: ["Lock"], defects: ["Scratch", "Worn grip"] })).toBe("Rides well.\n\nIncluded: Lock\n\nKnown issues: Scratch; Worn grip"));
  it("cuts titles between words", () => { expect(fitTitle("Road bike size 56", 12)).toBe("Road bike"); expect(fitTitle("Road bike", 9)).toBe("Road bike"); expect(fitTitle("a".repeat(90), 80)).toHaveLength(80); });
});

describe("keeping an item from selling twice", () => {
  const live = (automatic: boolean) => ({ status: "live" as const, automatic });
  it("comes down everywhere once it's in a deal, sold, withdrawn or flagged", () => {
    for (const status of ["reserved", "sold", "withdrawn", "expired"]) { expect(nextStep({ status }, live(true))).toBe("take_down"); expect(nextStep({ status }, live(false))).toBe("ask_take_down"); }
    expect(nextStep({ status: "active", flagged: true }, live(true))).toBe("take_down");
    expect(nextStep({ status: "active" }, live(true))).toBeNull();
  });
  it("asks before anything goes back up", () => { expect(nextStep({ status: "active" }, { status: "paused", automatic: true })).toBe("offer_back"); expect(nextStep({ status: "reserved" }, { status: "paused", automatic: true })).toBeNull(); expect(nextStep({ status: "sold" }, { status: "paused", automatic: true })).toBe("close"); });
  it("leaves finished postings alone", () => { for (const status of ["removed", "sold", "publishing"] as const) expect(nextStep({ status: "sold" }, { status, automatic: true })).toBeNull(); });
});

describe("eBay", () => {
  it("uses codes eBay accepts", () => expect(ebaySku("44627f4b-f066-4686-85a3-f85d0eb73876")).toMatch(/^[a-z0-9]{1,50}$/));
  it("suggests only conditions the category allows, and never a better grade than the seller's", () => {
    expect(suggestCondition("good", ["1000", "3000", "7000"])).toBe("3000"); expect(suggestCondition("poor", ["1000", "3000"])).toBeNull();
    for (const c of ["like_new", "good", "fair", "poor"] as const) expect(suggestCondition(c, ["1000", "1500"])).toBeNull();
    expect(Object.keys(EBAY_CONDITION)).toContain(suggestCondition("fair", ["6000"]));
  });
  let m: typeof import("@/lib/marketplaces/ebay");
  beforeAll(async () => { process.env.APP_ENCRYPTION_KEY = "ab".repeat(32); process.env.EBAY_CLIENT_ID = "cid"; process.env.EBAY_CLIENT_SECRET = "s"; process.env.EBAY_RUNAME = "Ru-Name"; m = await import("@/lib/marketplaces/ebay"); });
  it("answers the ownership check in eBay's order", () => expect(m.deletionChallenge("c", "t", "https://x/e")).toBe(createHash("sha256").update("cthttps://x/e").digest("hex")));
  it("ties the round trip to the member who started it", () => {
    const c = m.sealState("st", "u1", 1000);
    expect(m.checkState(c, "st", "u1", 2000)).toBe(true); expect(m.checkState(c, "st", "u2", 2000)).toBe(false); expect(m.checkState(c, "no", "u1", 2000)).toBe(false);
    expect(m.checkState(c, "st", "u1", 1000 + 11 * 60_000)).toBe(false); expect(m.checkState(c.slice(0, -2) + "xx", "st", "u1", 2000)).toBe(false); expect(m.checkState(undefined, "st", "u1")).toBe(false);
  });
  it("asks only for what selling needs", () => { const u = new URL(m.consentUrl("st")); expect(u.origin).toBe("https://auth.ebay.com"); expect(u.searchParams.get("redirect_uri")).toBe("Ru-Name"); expect(u.searchParams.get("scope")).not.toMatch(/fulfillment|finances|sell\.account(?!\.readonly)/); });
});
