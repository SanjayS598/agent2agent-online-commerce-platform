import "server-only";
import data from "./places-data.json";
import { STATE_CENTROIDS } from "./geo";

/**
 * Finds a US ZIP or town from a built-in table (scripts/build-places.py), so what people type is never sent to a
 * geocoding service.
 */
export interface Place { label: string; city: string | null; region: string | null; lat: number; lng: number }
type Town = Place & { key: string };

const STATE_NAMES: Record<string, string> = Object.fromEntries("Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY".split(",").map((s) => [s.slice(0, -3).toLowerCase(), s.slice(-2)]));
const NAME_OF: Record<string, string> = Object.fromEntries(Object.entries(STATE_NAMES).map(([name, code]) => [code, name]));
const ALSO: Record<string, string> = { nyc: "new york, NY", "new york city": "new york, NY", "the bronx": "bronx, NY", la: "los angeles, CA", sf: "san francisco, CA", philly: "philadelphia, PA", vegas: "las vegas, NV", dc: "washington, DC", "washington d c": "washington, DC" };
/** "St. Louis", "saint louis" and "St Louis" are one place. */
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^saint /, "st ").replace(/^fort /, "ft ").replace(/^mount /, "mt ");

let table: { towns: Town[]; byName: Map<string, Town[]>; zips: Map<string, [number, number]>; areas: Map<string, [number, number]> } | null = null;
function load() {
  if (table) return table;
  // Biggest first, so a bare "Portland" means Oregon.
  const towns = data.places.split("\n").map((l): Town => { const [city, region, lat, lng] = l.split("|"); return { key: norm(city), label: `${city}, ${region}`, city, region, lat: +lat, lng: +lng }; });
  const byName = new Map<string, Town[]>(), zips = new Map<string, [number, number]>(), sums = new Map<string, [number, number, number]>();
  for (const t of towns) { const had = byName.get(t.key); if (had) had.push(t); else byName.set(t.key, [t]); }
  for (const l of data.zips.split("\n")) {
    const [z, a, b] = l.split("|"), s = sums.get(z.slice(0, 3)) ?? [0, 0, 0];
    zips.set(z, [+a, +b]); sums.set(z.slice(0, 3), [s[0] + +a, s[1] + +b, s[2] + 1]);
  }
  return (table = { towns, byName, zips, areas: new Map([...sums].map(([k, [a, b, n]]) => [k, [a / n, b / n]])) });
}
const plain = ({ key: _k, ...p }: Town): Place => p;

/** Splits "Denver, CO", "denver colorado" or "Denver" into the town and, if given, the state. */
function split(text: string): { town: string; region: string | null } {
  const t = norm(text), words = t.split(" ");
  for (const n of [3, 2, 1]) {
    if (words.length <= n) continue;
    const tail = words.slice(-n).join(" "), region = n === 1 && tail.toUpperCase() in STATE_CENTROIDS ? tail.toUpperCase() : STATE_NAMES[tail];
    if (region) return { town: words.slice(0, -n).join(" "), region };
  }
  return { town: t, region: null };
}

export function findPlace(raw: string | null | undefined): Place | null {
  const text = raw?.trim().slice(0, 80);
  if (!text) return null;
  const zip = /^(\d{5})(-\d{4})?$/.exec(text)?.[1];
  if (zip) { const at = load().zips.get(zip); return at ? { label: zip, city: null, region: null, lat: at[0], lng: at[1] } : null; }
  const { byName } = load(), whole = ALSO[norm(text)] ?? text;
  // "Kansas City" and "Oklahoma City" before reading a state out of the words.
  const { town, region } = split(whole), hit = (region ? byName.get(town)?.find((t) => t.region === region) : undefined) ?? byName.get(norm(whole))?.[0];
  return hit ? plain(hit) : null;
}

/** Towns starting with what's typed so far, biggest first. */
export function suggestPlaces(raw: string, limit = 6): Place[] {
  const text = raw.trim().slice(0, 80);
  if (/^\d/.test(text)) { const p = findPlace(text); return p ? [p] : []; }
  if (norm(text).length < 2) return [];
  const { towns } = load(), whole = norm(text), { town, region } = split(text), out: Place[] = [], first = findPlace(text);
  if (first) out.push(first);
  for (const t of towns) {
    if (out.length >= limit) break;
    if ((`${t.key} ${t.region!.toLowerCase()}`.startsWith(whole) || `${t.key} ${NAME_OF[t.region!]}`.startsWith(whole) || (region && t.region === region && t.key.startsWith(town))) && t.label !== first?.label) out.push(plain(t));
  }
  return out;
}

export interface Located { lat: number | null; lng: number | null; postal_code?: string | null; city?: string | null; region?: string | null }
/** The middle of a ZIP, or of its neighbours for PO box ZIPs the Census doesn't map. */
export function zipPoint(zip: string | null | undefined): [number, number] | null {
  const z = /^\d{5}/.exec(zip?.trim() ?? "")?.[0];
  return z ? load().zips.get(z) ?? load().areas.get(z.slice(0, 3)) ?? null : null;
}
/**
 * Where something is. People who don't share a precise location used to be put in the middle of their state, which can
 * be hundreds of miles off, so their ZIP or town is used in its place.
 */
export function pointOf(x: Located): [number, number] | null {
  const mid = x.region ? STATE_CENTROIDS[x.region] : undefined;
  if (x.lat != null && x.lng != null && !(mid && x.lat === mid[0] && x.lng === mid[1])) return [x.lat, x.lng];
  const town = x.city && x.region ? load().byName.get(norm(x.city))?.find((t) => t.region === x.region) : undefined;
  return zipPoint(x.postal_code) ?? (town ? [town.lat, town.lng] : null) ?? (x.lat != null && x.lng != null ? [x.lat, x.lng] : null);
}
export function milesApart(a: Located, b: Located): number | null {
  const p = pointOf(a), q = pointOf(b);
  if (!p || !q) return null;
  const r = (d: number) => (d * Math.PI) / 180, h = Math.sin(r(q[0] - p[0]) / 2) ** 2 + Math.cos(r(p[0])) * Math.cos(r(q[0])) * Math.sin(r(q[1] - p[1]) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}
