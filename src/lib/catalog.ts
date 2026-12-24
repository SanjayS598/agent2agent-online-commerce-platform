/**
 * Product knowledge used by the deterministic agent layer: identification from
 * text, category-specific listing questions, spec normalisation, and reference
 * prices. Reference prices are *seed* evidence only — live estimates come from
 * market_observations and always carry a confidence level.
 */

export type Condition = "new" | "like_new" | "good" | "fair" | "poor";
export const CONDITIONS: Condition[] = ["new", "like_new", "good", "fair", "poor"];
export const CONDITION_LABEL: Record<Condition, string> = {
  new: "New",
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  poor: "For parts",
};
/** Multiplier relative to a "good" condition reference price. */
export const CONDITION_FACTOR: Record<Condition, number> = {
  new: 1.22,
  like_new: 1.1,
  good: 1,
  fair: 0.82,
  poor: 0.45,
};
export const conditionRank = (c: Condition) => CONDITIONS.length - CONDITIONS.indexOf(c);

export interface CategoryDef {
  slug: string;
  name: string;
  group: "Electronics" | "Home" | "Gaming" | "Lifestyle";
  questions: SpecQuestion[];
  defaultWeightOz: number;
  packaging: string;
}

export interface SpecQuestion {
  key: string;
  ask: string;
  kind: "text" | "number" | "boolean" | "choice";
  options?: string[];
  unit?: string;
  /** Disclosure-critical: must be asked before publishing. */
  required?: boolean;
}

const battery: SpecQuestion = { key: "battery_health", ask: "What's the battery health (or cycle count)?", kind: "text", required: true };
const issues: SpecQuestion = { key: "issues", ask: "Any damage or functional issues a buyer should know about?", kind: "text", required: true };
const accessories: SpecQuestion = { key: "accessories", ask: "Which accessories are included (charger, box, cables)?", kind: "text" };

export const CATEGORIES: CategoryDef[] = [
  {
    slug: "laptops", name: "Laptops", group: "Electronics", defaultWeightOz: 72,
    packaging: "Wrap in an anti-static sleeve, then 2 inches of bubble wrap on every side in a double-wall box. Ship the charger in a separate bag.",
    questions: [
      { key: "model_year", ask: "Which model and year is it?", kind: "text", required: true },
      { key: "chip", ask: "Which processor or chip does it have?", kind: "text", required: true },
      { key: "ram_gb", ask: "How much RAM?", kind: "number", unit: "GB", required: true },
      { key: "storage_gb", ask: "How much storage?", kind: "number", unit: "GB", required: true },
      battery, issues, accessories,
    ],
  },
  {
    slug: "phones", name: "Phones", group: "Electronics", defaultWeightOz: 14,
    packaging: "Factory reset and remove the SIM. Use a padded box with the phone wrapped in bubble wrap; screen facing inward.",
    questions: [
      { key: "model_year", ask: "Which model is it?", kind: "text", required: true },
      { key: "storage_gb", ask: "Storage capacity?", kind: "number", unit: "GB", required: true },
      { key: "carrier", ask: "Is it unlocked or tied to a carrier?", kind: "text", required: true },
      battery, issues, accessories,
    ],
  },
  {
    slug: "tablets", name: "Tablets", group: "Electronics", defaultWeightOz: 32,
    packaging: "Wrap in bubble wrap with cardboard sheets on both faces; box with at least 1 inch of padding.",
    questions: [
      { key: "model_year", ask: "Which model and generation?", kind: "text", required: true },
      { key: "storage_gb", ask: "Storage capacity?", kind: "number", unit: "GB", required: true },
      { key: "connectivity", ask: "Wi-Fi only or cellular?", kind: "text" },
      battery, issues, accessories,
    ],
  },
  {
    slug: "gaming", name: "Gaming", group: "Gaming", defaultWeightOz: 160,
    packaging: "Original box if you have it. Otherwise wrap the console in bubble wrap and fill voids so it cannot shift.",
    questions: [
      { key: "edition", ask: "Which edition (disc, digital, slim, pro)?", kind: "text", required: true },
      { key: "storage_gb", ask: "Storage capacity?", kind: "number", unit: "GB" },
      { key: "controllers", ask: "How many controllers are included?", kind: "number" },
      issues, accessories,
    ],
  },
  {
    slug: "monitors", name: "Monitors", group: "Electronics", defaultWeightOz: 240,
    packaging: "Detach the stand. Protect the panel with foam or cardboard, never press on the screen. Double box if possible.",
    questions: [
      { key: "size_in", ask: "Screen size?", kind: "number", unit: "in", required: true },
      { key: "resolution", ask: "Resolution and refresh rate?", kind: "text", required: true },
      { key: "dead_pixels", ask: "Any dead pixels, backlight bleed, or burn-in?", kind: "text", required: true },
      issues, accessories,
    ],
  },
  {
    slug: "audio", name: "Audio", group: "Electronics", defaultWeightOz: 24,
    packaging: "Use the original case if available; wrap in bubble wrap inside a small box.",
    questions: [
      { key: "model_year", ask: "Which model is it?", kind: "text", required: true },
      battery, issues, accessories,
    ],
  },
  {
    slug: "cameras", name: "Cameras", group: "Electronics", defaultWeightOz: 48,
    packaging: "Remove the battery and memory card. Cap the body and lens; wrap separately with bubble wrap.",
    questions: [
      { key: "model_year", ask: "Body model and lens (if any)?", kind: "text", required: true },
      { key: "shutter_count", ask: "Shutter count, if you know it?", kind: "text", required: true },
      issues, accessories,
    ],
  },
  {
    slug: "furniture", name: "Furniture", group: "Home", defaultWeightOz: 800,
    packaging: "Local pickup recommended. If shipping, disassemble and wrap each piece with moving blankets.",
    questions: [
      { key: "dimensions", ask: "What are the dimensions (W × D × H)?", kind: "text", required: true },
      { key: "material", ask: "Material and color?", kind: "text" },
      { key: "wear", ask: "Any stains, tears, scratches or wobble?", kind: "text", required: true },
      { key: "access", ask: "Pickup access — stairs, elevator, ground floor? Does it need disassembly?", kind: "text", required: true },
    ],
  },
  {
    slug: "appliances", name: "Appliances", group: "Home", defaultWeightOz: 200,
    packaging: "Clean and dry fully. Secure moving parts with tape and pad all sides.",
    questions: [
      { key: "model_year", ask: "Brand and model?", kind: "text", required: true },
      { key: "works", ask: "Does everything work as expected?", kind: "text", required: true },
      issues,
    ],
  },
  {
    slug: "bikes", name: "Bikes", group: "Lifestyle", defaultWeightOz: 480,
    packaging: "Local pickup recommended. For shipping, use a bike box with pedals removed and handlebars turned.",
    questions: [
      { key: "frame_size", ask: "Frame size?", kind: "text", required: true },
      { key: "service", ask: "When was it last serviced? Any worn parts?", kind: "text", required: true },
      issues,
    ],
  },
  {
    slug: "home", name: "Home & Decor", group: "Home", defaultWeightOz: 64,
    packaging: "Wrap fragile items individually and fill voids with paper.",
    questions: [issues, { key: "dimensions", ask: "Rough dimensions?", kind: "text" }],
  },
  {
    slug: "other", name: "Other", group: "Lifestyle", defaultWeightOz: 48,
    packaging: "Pad on all sides in a sturdy box.",
    questions: [issues],
  },
];
export const CATEGORY_BY_SLUG = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c])) as Record<string, CategoryDef>;

export interface CatalogProduct {
  key: string;
  title: string;
  brand: string;
  category: string;
  /** lowercase phrases; more specific phrases score higher */
  aliases: string[];
  /** reference used price in "good" condition, cents */
  refCents: number;
  /** typical retail when new, cents */
  msrpCents?: number;
  specs: Record<string, string | number>;
  image?: string;
  weightOz?: number;
}

const p = (
  key: string, title: string, brand: string, category: string, aliases: string[],
  refUsd: number, msrpUsd: number | undefined, specs: Record<string, string | number> = {}, weightOz?: number,
): CatalogProduct => ({ key, title, brand, category, aliases, refCents: refUsd * 100, msrpCents: msrpUsd ? msrpUsd * 100 : undefined, specs, weightOz });

export const CATALOG: CatalogProduct[] = [
  p("macbook-air-m4-13", "MacBook Air 13\" M4", "Apple", "laptops", ["macbook air m4", "air m4", "macbook air 13 m4", "m4 macbook air"], 760, 999, { chip: "Apple M4", ram_gb: 16, storage_gb: 256 }),
  p("macbook-air-m3-13", "MacBook Air 13\" M3", "Apple", "laptops", ["macbook air m3", "air m3", "m3 macbook air"], 640, 1099, { chip: "Apple M3", ram_gb: 8, storage_gb: 256 }),
  p("macbook-air-m2-13", "MacBook Air 13\" M2", "Apple", "laptops", ["macbook air m2", "air m2", "m2 macbook air"], 520, 1099, { chip: "Apple M2", ram_gb: 8, storage_gb: 256 }),
  p("macbook-air-m1", "MacBook Air M1", "Apple", "laptops", ["macbook air m1", "air m1", "m1 macbook air"], 390, 999, { chip: "Apple M1", ram_gb: 8, storage_gb: 256 }),
  p("macbook-pro-14-m4", "MacBook Pro 14\" M4", "Apple", "laptops", ["macbook pro m4", "macbook pro 14", "mbp m4"], 1250, 1599, { chip: "Apple M4", ram_gb: 16, storage_gb: 512 }),
  p("macbook-pro-16-m3-pro", "MacBook Pro 16\" M3 Pro", "Apple", "laptops", ["macbook pro 16", "m3 pro"], 1600, 2499, { chip: "Apple M3 Pro", ram_gb: 18, storage_gb: 512 }),
  p("dell-xps-13", "Dell XPS 13", "Dell", "laptops", ["xps 13", "dell xps"], 520, 999, { chip: "Intel Core Ultra 7", ram_gb: 16, storage_gb: 512 }),
  p("thinkpad-x1-carbon", "ThinkPad X1 Carbon Gen 12", "Lenovo", "laptops", ["x1 carbon", "thinkpad x1", "thinkpad"], 780, 1649, { chip: "Intel Core Ultra 7", ram_gb: 16, storage_gb: 512 }),
  p("gaming-pc-rtx4070", "Gaming PC (RTX 4070)", "Custom", "gaming", ["gaming pc", "gaming computer", "rtx 4070", "desktop pc"], 950, 1600, { gpu: "RTX 4070", ram_gb: 32 }, 480),
  p("iphone-17", "iPhone 17", "Apple", "phones", ["iphone 17"], 640, 799, { storage_gb: 256 }),
  p("iphone-17-pro", "iPhone 17 Pro", "Apple", "phones", ["iphone 17 pro"], 900, 1099, { storage_gb: 256 }),
  p("iphone-16", "iPhone 16", "Apple", "phones", ["iphone 16"], 520, 799, { storage_gb: 128 }),
  p("iphone-16-pro", "iPhone 16 Pro", "Apple", "phones", ["iphone 16 pro"], 700, 999, { storage_gb: 128 }),
  p("iphone-15", "iPhone 15", "Apple", "phones", ["iphone 15"], 400, 799, { storage_gb: 128 }),
  p("iphone-15-pro", "iPhone 15 Pro", "Apple", "phones", ["iphone 15 pro"], 520, 999, { storage_gb: 128 }),
  p("iphone-14", "iPhone 14", "Apple", "phones", ["iphone 14"], 300, 699, { storage_gb: 128 }),
  p("pixel-10-pro", "Pixel 10 Pro", "Google", "phones", ["pixel 10 pro", "pixel 10"], 640, 999, { storage_gb: 128 }),
  p("galaxy-s25", "Galaxy S25", "Samsung", "phones", ["galaxy s25", "s25"], 480, 799, { storage_gb: 128 }),
  p("ipad-air-m2", "iPad Air M2", "Apple", "tablets", ["ipad air m2", "ipad air"], 420, 599, { storage_gb: 128 }),
  p("ipad-pro-m4", "iPad Pro 11\" M4", "Apple", "tablets", ["ipad pro m4", "ipad pro"], 780, 999, { storage_gb: 256 }),
  p("ipad-10", "iPad (10th gen)", "Apple", "tablets", ["ipad 10", "ipad 10th", "ipad"], 220, 349, { storage_gb: 64 }),
  p("ps5-disc", "PlayStation 5 (Disc)", "Sony", "gaming", ["ps5 disc", "playstation 5 disc", "playstation 5", "ps5"], 350, 499, { edition: "Disc", storage_gb: 825 }, 160),
  p("ps5-pro", "PlayStation 5 Pro", "Sony", "gaming", ["ps5 pro", "playstation 5 pro"], 560, 699, { edition: "Pro", storage_gb: 2000 }, 160),
  p("xbox-series-x", "Xbox Series X", "Microsoft", "gaming", ["xbox series x", "xbox"], 330, 499, { storage_gb: 1000 }, 170),
  p("switch-2", "Nintendo Switch 2", "Nintendo", "gaming", ["switch 2", "nintendo switch 2"], 380, 449, {}, 40),
  p("switch-oled", "Nintendo Switch OLED", "Nintendo", "gaming", ["switch oled", "nintendo switch", "switch"], 230, 349, {}, 40),
  p("steam-deck-oled", "Steam Deck OLED", "Valve", "gaming", ["steam deck"], 420, 549, { storage_gb: 512 }, 48),
  p("dell-s2721dgf", "Dell 27\" Gaming Monitor S2721DGF", "Dell", "monitors", ["dell 27", "s2721dgf", "dell monitor", "27 inch gaming monitor", "27\" gaming monitor"], 170, 349, { size_in: 27, resolution: "2560×1440 165Hz" }),
  p("lg-27gp850", "LG UltraGear 27GP850", "LG", "monitors", ["lg ultragear", "27gp850", "lg 27"], 210, 449, { size_in: 27, resolution: "2560×1440 180Hz" }),
  p("apple-studio-display", "Apple Studio Display", "Apple", "monitors", ["studio display"], 1050, 1599, { size_in: 27, resolution: "5120×2880 60Hz" }),
  p("samsung-odyssey-g7", "Samsung Odyssey G7 32\"", "Samsung", "monitors", ["odyssey g7", "samsung odyssey"], 330, 699, { size_in: 32, resolution: "2560×1440 240Hz" }),
  p("airpods-pro-2", "AirPods Pro 2", "Apple", "audio", ["airpods pro", "airpods"], 130, 249, {}),
  p("sony-wh1000xm5", "Sony WH-1000XM5", "Sony", "audio", ["wh-1000xm5", "xm5", "sony headphones"], 210, 399, {}),
  p("sonos-era-100", "Sonos Era 100", "Sonos", "audio", ["sonos era", "sonos"], 160, 249, {}),
  p("fujifilm-x100vi", "Fujifilm X100VI", "Fujifilm", "cameras", ["x100vi", "x100v", "fujifilm x100"], 1500, 1599, {}),
  p("sony-a7iv", "Sony A7 IV", "Sony", "cameras", ["a7 iv", "a7iv", "sony a7"], 1650, 2499, {}),
  p("herman-miller-aeron", "Herman Miller Aeron", "Herman Miller", "furniture", ["aeron", "herman miller aeron", "herman miller"], 480, 1395, { size: "B" }, 720),
  p("steelcase-leap-v2", "Steelcase Leap V2", "Steelcase", "furniture", ["steelcase leap", "leap v2", "steelcase"], 380, 1300, {}, 720),
  p("office-chair", "Ergonomic office chair", "Various", "furniture", ["office chair", "desk chair", "ergonomic chair"], 150, 350, {}, 560),
  p("standing-desk", "Electric standing desk", "Various", "furniture", ["standing desk", "sit stand desk", "uplift desk", "fully jarvis"], 280, 600, {}, 1400),
  p("ikea-kallax", "IKEA Kallax shelf 4×4", "IKEA", "furniture", ["kallax"], 70, 150, {}, 1100),
  p("west-elm-sofa", "West Elm Harmony sofa", "West Elm", "furniture", ["west elm sofa", "harmony sofa", "sofa", "couch"], 900, 2400, {}, 2400),
  p("dining-table", "Solid wood dining table", "Various", "furniture", ["dining table", "kitchen table"], 260, 900, {}, 1600),
  p("bed-frame-queen", "Queen bed frame", "Various", "furniture", ["bed frame", "queen bed"], 160, 500, {}, 1200),
  p("dyson-v15", "Dyson V15 Detect", "Dyson", "appliances", ["dyson v15", "dyson vacuum", "dyson"], 380, 749, {}, 120),
  p("breville-barista", "Breville Barista Express", "Breville", "appliances", ["barista express", "breville", "espresso machine"], 380, 749, {}, 360),
  p("kitchenaid-mixer", "KitchenAid Artisan stand mixer", "KitchenAid", "appliances", ["kitchenaid", "stand mixer"], 220, 449, {}, 400),
  p("trek-fx3", "Trek FX 3 Disc", "Trek", "bikes", ["trek fx", "trek", "hybrid bike"], 650, 1200, {}, 480),
  p("specialized-allez", "Specialized Allez", "Specialized", "bikes", ["specialized allez", "road bike", "specialized"], 700, 1300, {}, 400),
  p("vitamix-5200", "Vitamix 5200", "Vitamix", "appliances", ["vitamix", "blender"], 220, 449, {}, 180),
  p("dyson-airwrap", "Dyson Airwrap", "Dyson", "home", ["airwrap"], 330, 599, {}, 60),
  p("tv-lg-c3-55", "LG C3 55\" OLED TV", "LG", "home", ["lg c3", "oled tv", "55 inch tv", "tv"], 800, 1499, {}, 900),
];
export const CATALOG_BY_KEY = Object.fromEntries(CATALOG.map((c) => [c.key, c])) as Record<string, CatalogProduct>;

const norm = (s: string) => s.toLowerCase()
  .replace(/(\d+(?:\.\d+)?)\s*(?:["“”″]|''|-?\s?inch(?:es)?\b|-?in\b)/g, "$1") // 13", 13-inch, 13 in → 13
  .replace(/[“”"″]/g, " ").replace(/[^a-z0-9\s.-]/g, " ").replace(/\s+/g, " ").trim();

/** Best catalog match for free text. Prefers the most specific alias. */
export function identifyProduct(text: string): { product: CatalogProduct; score: number } | null {
  const t = ` ${norm(text)} `;
  const words = new Set(t.trim().split(" "));
  let best: { product: CatalogProduct; score: number } | null = null;
  for (const prod of CATALOG) {
    for (const a of prod.aliases) {
      const alias = norm(a);
      const parts = alias.split(" ");
      let score = 0;
      if (t.includes(` ${alias} `) || (t.includes(` ${alias}`) && alias.length > 6)) score = alias.length + parts.length * 3;
      // Same words in a different order or with extra words between them ("MacBook Air 13 M4").
      else if (parts.length >= 2 && parts.every((w) => words.has(w))) score = alias.length + parts.length * 3 - 2;
      if (score && (!best || score > best.score)) best = { product: prod, score };
    }
  }
  return best;
}

/** Guess a category from free text when no product matched. */
export function guessCategory(text: string): string | null {
  const t = norm(text);
  const rules: [RegExp, string][] = [
    [/\b(laptop|notebook|macbook|chromebook|thinkpad)\b/, "laptops"],
    [/\b(phone|iphone|pixel|galaxy|smartphone)\b/, "phones"],
    [/\b(ipad|tablet)\b/, "tablets"],
    [/\b(ps5|playstation|xbox|nintendo|switch|console|gaming pc|steam deck)\b/, "gaming"],
    [/\b(monitor|display|screen)\b/, "monitors"],
    [/\b(headphone|earbud|airpods|speaker|soundbar)\b/, "audio"],
    [/\b(camera|lens|dslr|mirrorless)\b/, "cameras"],
    [/\b(chair|desk|sofa|couch|table|bed|dresser|shelf|bookcase|furniture|nightstand)\b/, "furniture"],
    [/\b(vacuum|mixer|espresso|blender|microwave|fridge|appliance|air fryer)\b/, "appliances"],
    [/\b(bike|bicycle|e-bike|ebike)\b/, "bikes"],
    [/\b(tv|television|lamp|rug|decor|mirror|plant)\b/, "home"],
  ];
  for (const [re, cat] of rules) if (re.test(t)) return cat;
  return null;
}

/** Extract structured specs mentioned in free text (RAM, storage, chip, size…). */
export function extractSpecs(text: string): Record<string, string | number> {
  const t = norm(text);
  const out: Record<string, string | number> = {};
  const ram = t.match(/(\d{1,3})\s?gb\s?(ram|memory|unified)/) ?? t.match(/(\d{1,3})\s?gb\s?\/\s?\d/);
  if (ram) out.ram_gb = Number(ram[1]);
  const storage = t.match(/(\d{3,4}|[1-8])\s?(gb|tb)\s?(ssd|storage|flash)?(?!\s?(ram|memory))/g);
  if (storage) {
    for (const s of storage) {
      const m = s.match(/(\d+)\s?(gb|tb)/)!;
      const gb = m[2] === "tb" ? Number(m[1]) * 1000 : Number(m[1]);
      if (gb >= 64 && gb !== out.ram_gb) { out.storage_gb = gb; break; }
    }
  }
  const chip = t.match(/\b(m[1-5])( pro| max)?\b/);
  if (chip) out.chip = `Apple ${chip[1].toUpperCase()}${chip[2] ? chip[2].replace(/\b\w/g, (c) => c.toUpperCase()) : ""}`;
  const size = t.match(/(\d{2})(\s?-?\s?inch|\s?in\b|")/);
  if (size) out.size_in = Number(size[1]);
  const year = t.match(/\b(20[12]\d)\b/);
  if (year) out.year = Number(year[1]);
  const battery = t.match(/(\d{2,3})\s?%\s?(battery|health)?/);
  if (battery) out.battery_health = `${battery[1]}%`;
  return out;
}

export function detectCondition(text: string): Condition | null {
  const t = norm(text);
  if (/\b(sealed|brand new|new in box|unopened|nib)\b/.test(t)) return "new";
  if (/\b(like new|mint|pristine|barely used|excellent)\b/.test(t)) return "like_new";
  if (/\b(for parts|broken|not working|cracked|doesn t turn on|does not turn on)\b/.test(t)) return "poor";
  if (/\b(heavy wear|dents?|fair|worn|scuffed)\b/.test(t)) return "fair";
  if (/\b(good|minor scratches?|light wear|small scratch|works great|works perfectly)\b/.test(t)) return "good";
  return null;
}

export function detectDefects(text: string): string[] {
  const t = text.toLowerCase();
  const defects: string[] = [];
  const patterns = [/minor scratch(es)?/, /scratch(es)? on [a-z ]+/, /dent(s)? on [a-z ]+/, /crack(ed)? [a-z ]+/, /dead pixel(s)?/, /stain(s)?/, /tear(s)?/, /battery (service|replace)[a-z ]*/];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) defects.push(m[0]);
  }
  return [...new Set(defects)];
}

/** Product photography hosted in the public `catalog` bucket (Unsplash License). */
const PHOTOS = new Set("apple-studio-display breville-barista dell-s2721dgf dell-xps-13 dining-table fujifilm-x100vi gaming-pc-rtx4070 herman-miller-aeron ikea-kallax ipad-10 ipad-air-m2 ipad-pro-m4 iphone-14 iphone-15-pro iphone-15 iphone-16-pro iphone-16 iphone-17-pro iphone-17 lg-27gp850 macbook-air-m1 macbook-air-m2-13 macbook-air-m3-13 macbook-air-m4-13 macbook-pro-14-m4 macbook-pro-16-m3-pro office-chair ps5-disc ps5-pro samsung-odyssey-g7 sony-a7iv sony-wh1000xm5 specialized-allez standing-desk steam-deck-oled steelcase-leap-v2 switch-2 switch-oled thinkpad-x1-carbon trek-fx3 tv-lg-c3-55 west-elm-sofa xbox-series-x".split(" "));
export function catalogImage(key: string | null | undefined): string | null {
  if (!key || !PHOTOS.has(key)) return null;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/catalog/products/${key}.jpg`;
}

const SPEC_LABEL: Record<string, string> = { storage_gb: "storage", ram_gb: "memory", screen_in: "screen size", battery_health: "battery health", dimensions: "dimensions", accessories: "what's included" };
/** "What are the dimensions?" / "What is the storage?" for a spec key. */
export function specQuestion(key: string) {
  const label = SPEC_LABEL[key] ?? key.replace(/_/g, " ");
  return /s$/.test(label) && !/ss$/.test(label) ? `What are the ${label}?` : label === "what's included" ? "What's included?" : `What is the ${label}?`;
}

/** Second-level categories offered on the listing form. */
export const SUBCATEGORIES: Record<string, string[]> = {
  laptops: ["Ultraportable", "Gaming laptop", "Workstation", "Chromebook", "2-in-1"], phones: ["iPhone", "Android phone", "Foldable", "Basic phone"],
  tablets: ["iPad", "Android tablet", "E-reader", "Drawing tablet"], gaming: ["Console", "Handheld", "Desktop PC", "Controller", "Game"],
  monitors: ["Gaming monitor", "Office monitor", "Ultrawide", "Portable"], audio: ["Headphones", "Earbuds", "Speaker", "Turntable", "Microphone"],
  cameras: ["Mirrorless", "DSLR", "Compact", "Lens", "Action camera"], furniture: ["Chair", "Desk", "Sofa", "Table", "Bed", "Storage"],
  appliances: ["Kitchen", "Vacuum", "Laundry", "Heating and cooling"], bikes: ["Road", "Mountain", "Hybrid", "Electric", "Kids"],
  home: ["Decor", "Lighting", "TV", "Personal care", "Tools"], other: ["Clothing", "Sports", "Books", "Music", "Collectible"],
};
