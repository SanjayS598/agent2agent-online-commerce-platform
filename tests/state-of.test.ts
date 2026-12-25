import { expect, it } from "vitest";
import data from "@/lib/places-data.json";
import { stateOf } from "@/lib/places";
import { STATE_CENTROIDS } from "@/lib/geo";

it.each([["78701", "TX"], ["22201", "VA"], ["20001", "DC"], ["99501", "AK"], ["07302", "NJ"], ["64106", "MO"], ["66101", "KS"], ["02139", "MA"], ["59718", "MT"], ["96813", "HI"]])("%s is in %s", (zip, state) => expect(stateOf(zip)).toBe(state));
it("doesn't invent one for a ZIP that isn't real", () => { for (const z of ["00000", "", "787", "abcde"]) expect(stateOf(z)).toBeNull(); });
it("agrees with the map for every ZIP we know", () => {
  const far = data.zips.split("\n").filter((l) => {
    const [z, lat, lng] = l.split("|"), s = stateOf(z), mid = s ? STATE_CENTROIDS[s] : null;
    if (!mid) return !/^00[6-9]|^969|^96799/.test(z); // Puerto Rico and other territories
    return Math.hypot(+lat - mid[0], (+lng - mid[1]) * Math.cos((mid[0] * Math.PI) / 180)) * 69 > (s === "AK" ? 1300 : ["TX", "CA", "FL", "HI", "MI"].includes(s!) ? 520 : 340);
  });
  expect(far).toEqual([]);
});
