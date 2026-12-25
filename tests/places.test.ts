import { describe, expect, it } from "vitest";
import { findPlace, milesApart, pointOf, suggestPlaces, zipPoint } from "@/lib/places";
import { STATE_CENTROIDS } from "@/lib/geo";

describe("finding a place", () => {
  it("reads ZIPs, towns and states however they're typed", () => {
    for (const t of ["Denver, CO", "denver co", "Denver Colorado", "DENVER", " denver ,co "]) expect(findPlace(t)?.label, t).toBe("Denver, CO");
    expect(findPlace("78701")).toMatchObject({ label: "78701", lat: expect.closeTo(30.27, 1), lng: expect.closeTo(-97.74, 1) }); expect(findPlace("78701-1234")?.label).toBe("78701");
    expect(findPlace("Kansas City")?.label).toBe("Kansas City, MO"); expect(findPlace("Kansas City, KS")?.label).toBe("Kansas City, KS"); expect(findPlace("Oklahoma City")?.label).toBe("Oklahoma City, OK");
    expect(findPlace("New York")?.label).toBe("New York, NY"); expect(findPlace("NYC")?.label).toBe("New York, NY"); expect(findPlace("Washington DC")?.label).toBe("Washington, DC");
    expect(findPlace("Saint Louis")?.label).toBe("St. Louis, MO"); expect(findPlace("ft worth")?.label).toBe("Fort Worth, TX"); expect(findPlace("Portland")?.label).toBe("Portland, OR"); expect(findPlace("Portland, ME")?.label).toBe("Portland, ME");
    expect(findPlace("San Francisco")!.lng).toBeGreaterThan(-122.6); // not the Farallon Islands
  });
  it("says so when it doesn't know, instead of guessing", () => { for (const t of ["", "  ", null, undefined, "00000", "asdfgh", "Denver, ME", "12"]) expect(findPlace(t), String(t)).toBeNull(); });
  it("suggests bigger towns first, narrowed by state", () => {
    expect(suggestPlaces("spring", 3).map((p) => p.label)).toContain("Springfield, MO"); expect(suggestPlaces("springfield i")[0].label).toMatch(/^Springfield/);
    expect(suggestPlaces("spring il").every((p) => p.region === "IL")).toBe(true); expect(suggestPlaces("a")).toEqual([]); expect(suggestPlaces("787")).toEqual([]); expect(suggestPlaces("78701").map((p) => p.label)).toEqual(["78701"]);
    const s = suggestPlaces("portland").map((p) => p.label); expect(s[0]).toBe("Portland, OR"); expect(new Set(s).size).toBe(s.length); expect(s.length).toBeLessThanOrEqual(6);
  });
});
describe("measuring", () => {
  const [lat, lng] = STATE_CENTROIDS.TX, austin = findPlace("Austin, TX")!;
  it("uses the ZIP or town for someone who was put in the middle of their state", () => {
    expect(milesApart(austin, { lat, lng, region: "TX" })).toBeGreaterThan(80);
    expect(milesApart(austin, { lat, lng, region: "TX", postal_code: "78701" })).toBeLessThan(5); expect(milesApart(austin, { lat, lng, region: "TX", city: "austin" })).toBeLessThan(1);
  });
  it("keeps a precise location, and covers PO box ZIPs", () => { expect(pointOf({ lat: 30.1, lng: -97.1, region: "TX", postal_code: "10001" })).toEqual([30.1, -97.1]); expect(zipPoint("78767")![0]).toBeCloseTo(30.3, 0); expect(pointOf({ lat: null, lng: null })).toBeNull(); });
  it("gets a known distance right", () => expect(milesApart(findPlace("Denver, CO")!, findPlace("Boulder, CO")!)).toBeCloseTo(26, -1));
});
