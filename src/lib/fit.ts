/** Decides whether a listing is really the thing someone searched for. Pure, so it can be tested. */

import { guessCategory, identifyProduct } from "@/lib/catalog";

const FILLER = new Set(["the", "a", "an", "and", "or", "for", "with", "my", "me", "i", "to", "of", "in", "on", "under", "find", "get", "want", "looking", "buy", "need", "some", "any", "new", "used", "good", "cheap", "condition", "please", "about", "around", "less", "than", "up", "max", "at", "most", "something", "like"]);
const SAME: [RegExp, string][] = [[/\bps\s?([345])\b/g, "playstation $1"], [/\bmac book\b/g, "macbook"], [/\bair pods\b/g, "airpods"], [/\bhead phones\b/g, "headphones"]];
// Short names are expanded before hyphens go, so a Boss "PS-5" pedal never turns into a PlayStation.
const plain = (s: string) => { let t = s.toLowerCase().replace(/['’]/g, ""); for (const [re, to] of SAME) t = t.replace(re, to); t = t.replace(/(\w)-(?=\w)/g, "$1"); return t.replace(/[^a-z0-9.]+/g, " ").replace(/\.(?!\d)/g, " ").trim(); };
const stem = (w: string) => (w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w);
const words = (s: string) => plain(s).split(/\s+/).filter(Boolean).map(stem);
/** Sizes and capacities vary in how people write them, so they never rule a listing out. */
const MEASURE = /^\d+(\.\d+)?(gb|tb|mm|cm|in|inch|hz|w)?$/;

const PRICE = /(under|below|less than|up to|max(imum)?|at most|around|about|for)?\s*\$\s?\d[\d,.]*k?/g;
/** The words that matter in what someone typed, with any price removed. */
export function wanted(query: string) {
  const q = query.toLowerCase().replace(PRICE, " ");
  return [...new Set(words(q).filter((w) => !FILLER.has(w)))];
}

const EXTRA = /\b(case|cover|skin|strap|charger|cable|adapter|box only|empty box|for parts|parts only|not working|broken|as is|manual|replacement|screen protector|stand|mount|ear ?pads?|cushions?|remote|sticker|poster|lens cap|battery only|wanted|wtb|read description|template|decal|hanger|knobs?|potentiometers?|pots?|capacitors?|pick ?guard|control plate|ferrules?|wiring harness|switch tips?|neck plate|bridge|loaded body|body only|neck only|tuners?|strings|gig ?bag|shell only|housing|motherboard|logic board|keycaps?|faceplate|power supply|t-?shirt|cutting board|brochure|catalog|instructions|spare parts?|parts)\b/;

/** Things sold for a phone, tablet or laptop that carry its name in their titles. */
const ADDON = /\b(microphones?|mics?|lavalier|dock|docking|speakers?|holder|tripod|gimbal|interface|compatible|earphones?|headphones?|controller|power ?bank|jack)\b/;
const DEVICES = ["phones", "tablets", "laptops"];
const kindOf = (query: string) => identifyProduct(query)?.product.category ?? guessCategory(query) ?? guessCategory(words(query).join(" "));

/** Words that name different things, however much else matches. */
const EITHER = [["headphone", "earbud"], ["guitar", "bass"], ["laptop", "tablet"], ["console", "controller"]];

export function fits(query: string, title: string) {
  const want = wanted(query);
  if (!want.length) return false;
  const has = words(title), set = new Set(has), run = has.join("");
  const model = want.filter((w) => /\d/.test(w) && !MEASURE.test(w)), names = want.filter((w) => !/\d/.test(w)), numbers = want.filter((w) => /^\d{1,2}$/.test(w));
  if (EITHER.some(([a, b]) => (want.includes(a) && set.has(b) && !set.has(a)) || (want.includes(b) && set.has(a) && !set.has(b)))) return false;
  if (want.includes("playstation") && PEDAL.test(plain(title))) return false;
  // A model code has to be there: a WH-1000XM4 is not a WH-1000XM5.
  if (model.some((w) => !run.includes(w))) return false;
  // "PlayStation 5" and "iPhone 15": a short number right after a name is part of the name.
  for (const n of numbers) { const before = want[want.indexOf(n) - 1]; if (before && names.includes(before) && names.length <= 2 && !has.some((w, i) => w === n && has.slice(Math.max(0, i - 2), i).includes(before))) return false; }
  const hit = names.filter((w) => set.has(w) || run.includes(w)).length;
  if (names.length && hit / names.length < (model.length ? 0.34 : 0.67)) return false;
  // Cases, chargers and broken units, unless that's what was asked for. "With case" is fine.
  // "And" and "plus" start a list of extras only once the thing itself has been named, and "15 Plus" is a model.
  const main = plain(title).replace(/\b(with|w|include[sd]?|including|incl)\b.*$/, "").replace(/^(.*?)\b(and|(?<!\d )plus)\b.*$/, (all, before: string) => (want.some((w) => words(before).includes(w)) ? before : all));
  const extra = main.match(EXTRA)?.[0];
  if (extra && !plain(query).includes(extra)) return false;
  const addon = main.match(ADDON)?.[0];
  if (addon && !ADDON.test(plain(query)) && DEVICES.includes(kindOf(query) ?? "")) return false;
  return !new RegExp(`\\bfor\\b.*\\b(${want.map((w) => w.replace(/\./g, "\\.")).join("|")})`).test(main);
}

const PEDAL = /\b(pedal|guitar|shifter|synth|amp)\b/;
