/**
 * Amidly recommender: pure scoring (no I/O), so every part is unit-testable.
 *
 * Hybrid model:
 *  1. A taste profile built from declared preferences (onboarding, settings) plus implicit
 *     signals (views, negotiations, purchases, dismissals) with exponential time decay.
 *  2. Item-item collaborative filtering over co-engaged products ("people who wanted X also wanted Y").
 *  3. Marketplace context: deal quality against the price estimate, price fit, distance, freshness,
 *     seller reputation and live demand.
 *  4. Re-ranking with Maximal Marginal Relevance for variety, plus a reserved exploration slot so the
 *     feed doesn't collapse into one category.
 * Every recommendation carries the human reason that contributed most.
 */

export type SignalKind = "view" | "click" | "save" | "dismiss" | "negotiate" | "purchase" | "search" | "like";
export const SIGNAL_WEIGHT: Record<SignalKind, number> = { view: 1, click: 1.5, search: 2, save: 3, like: 3, negotiate: 5, purchase: 6, dismiss: -6 };
export const HALF_LIFE_DAYS = 21;

export const decay = (ageMs: number, halfLifeDays = HALF_LIFE_DAYS) => Math.pow(0.5, Math.max(0, ageMs) / (halfLifeDays * 864e5));

export interface Declared { kind: string; value: string }
export interface Signal { kind: SignalKind; listing_id: string | null; product_key: string | null; category: string | null; brand: string | null; price_cents: number | null; query: string | null; created_at: string }

export interface Profile {
  category: Map<string, number>;
  brand: Map<string, number>;
  product: Map<string, number>;
  tokens: Map<string, number>;
  /** Weighted mean and spread of ln(price) the user engages with; null when unknown. */
  price: { center: number; spread: number } | null;
  dismissed: Set<string>;
  goals: Set<string>;
  strength: number;
}

const STOP = new Set(["the", "a", "an", "and", "or", "for", "with", "my", "me", "i", "to", "of", "in", "on", "under", "find", "want", "looking", "buy", "sell", "new", "used", "good"]);
export const tokenize = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));

const PRICE_BANDS: Record<string, [number, number]> = { under_100: [1000, 10000], "100_500": [10000, 50000], "500_plus": [50000, 300000] };

function add(m: Map<string, number>, k: string | null | undefined, w: number) { if (k) m.set(k.toLowerCase(), (m.get(k.toLowerCase()) ?? 0) + w); }
function normalize(m: Map<string, number>) {
  const max = Math.max(0, ...[...m.values()].map(Math.abs));
  if (max > 0) for (const [k, v] of m) m.set(k, v / max);
  return m;
}

/** Builds the taste profile. productInfo resolves a product key to its category and brand. */
export function buildProfile(declared: Declared[], signals: Signal[], productInfo: (key: string) => { category: string; brand: string } | null, now = Date.now()): Profile {
  const p: Profile = { category: new Map(), brand: new Map(), product: new Map(), tokens: new Map(), price: null, dismissed: new Set(), goals: new Set(), strength: 0 };
  const prices: [number, number][] = [];
  for (const d of declared) {
    switch (d.kind) {
      case "category": add(p.category, d.value, 4); p.strength += 1; break;
      case "brand": add(p.brand, d.value, 3); p.strength += 1; break;
      case "liked_product": { add(p.product, d.value, 4); const info = productInfo(d.value); if (info) { add(p.category, info.category, 2); add(p.brand, info.brand, 1.5); } p.strength += 1; break; }
      case "interest": for (const t of tokenize(d.value)) add(p.tokens, t, 2); p.strength += 1; break;
      case "goal": p.goals.add(d.value); break;
      case "price_band": { const b = PRICE_BANDS[d.value]; if (b) prices.push([Math.log(Math.sqrt(b[0] * b[1])), 3]); break; }
      case "rejected": p.dismissed.add(d.value); break;
    }
  }
  for (const s of signals) {
    const w = SIGNAL_WEIGHT[s.kind] * decay(now - new Date(s.created_at).getTime());
    if (s.kind === "dismiss" && s.listing_id) p.dismissed.add(s.listing_id);
    add(p.category, s.category, w * 0.6);
    add(p.brand, s.brand, w * 0.5);
    add(p.product, s.product_key, w);
    if (s.query) for (const t of tokenize(s.query)) add(p.tokens, t, w * 0.5);
    if (w > 0 && s.price_cents && s.price_cents > 0) prices.push([Math.log(s.price_cents), w]);
    if (w > 0) p.strength += w;
  }
  if (prices.length) {
    const tw = prices.reduce((a, [, w]) => a + w, 0);
    const center = prices.reduce((a, [x, w]) => a + x * w, 0) / tw;
    const varc = prices.reduce((a, [x, w]) => a + w * (x - center) ** 2, 0) / tw;
    p.price = { center, spread: Math.max(0.45, Math.sqrt(varc)) };
  }
  normalize(p.category); normalize(p.brand); normalize(p.product); normalize(p.tokens);
  return p;
}

/**
 * Item-item collaborative filtering. `mine` is the user's positively engaged products; `others` maps
 * each other user to the products they engaged. Users are weighted by cosine overlap with this user.
 */
export function collaborative(mine: Set<string>, others: Map<string, Set<string>>): Map<string, number> {
  const out = new Map<string, number>();
  if (!mine.size) return out;
  for (const theirs of others.values()) {
    let overlap = 0;
    for (const k of theirs) if (mine.has(k)) overlap++;
    if (!overlap) continue;
    const sim = overlap / Math.sqrt(mine.size * theirs.size);
    for (const k of theirs) if (!mine.has(k)) out.set(k, (out.get(k) ?? 0) + sim);
  }
  return normalize(out);
}

export interface Candidate {
  id: string; title: string; category: string; categoryName: string; brand: string | null; product_key: string | null;
  price_cents: number; published_at: string | null; miles: number | null; sellerRep: number | null;
  estimateCents: number | null; estimateConfidence: "high" | "medium" | "low" | "none"; demand: number;
}
export interface Context { budgetCents: number | null; radiusMiles: number; localPref: "local" | "shipped" | "either"; cf: Map<string, number>; now?: number }

export const WEIGHTS = { content: 0.34, collab: 0.16, deal: 0.16, priceFit: 0.1, distance: 0.08, freshness: 0.06, quality: 0.05, popularity: 0.05 } as const;
type Part = keyof typeof WEIGHTS;
export interface Scored { c: Candidate; score: number; parts: Record<Part, number>; reason: string }

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const CONF = { high: 1, medium: 0.7, low: 0.4, none: 0 } as const;

export function scoreCandidate(c: Candidate, p: Profile, ctx: Context): Scored {
  const now = ctx.now ?? Date.now();
  const cat = p.category.get(c.category.toLowerCase()) ?? 0;
  const prod = c.product_key ? p.product.get(c.product_key.toLowerCase()) ?? 0 : 0;
  const brand = c.brand ? p.brand.get(c.brand.toLowerCase()) ?? 0 : 0;
  const toks = tokenize(c.title);
  const text = toks.length ? toks.reduce((a, t) => a + Math.max(0, p.tokens.get(t) ?? 0), 0) / Math.sqrt(toks.length) : 0;
  const content = clamp(0.45 * cat + 0.35 * prod + 0.2 * brand + 0.2 * clamp(text), -1, 1);

  const collab = c.product_key ? ctx.cf.get(c.product_key.toLowerCase()) ?? 0 : 0;
  const discount = c.estimateCents ? (c.estimateCents - c.price_cents) / c.estimateCents : 0;
  const deal = clamp(discount * 4, -1, 1) * CONF[c.estimateConfidence];

  let priceFit = 0.5;
  if (p.price) priceFit = Math.exp(-((Math.log(c.price_cents) - p.price.center) ** 2) / (2 * p.price.spread ** 2));
  if (ctx.budgetCents && c.price_cents > ctx.budgetCents * 1.1) priceFit -= 0.6;

  let distance = 0.5;
  if (c.miles != null) {
    const r = Math.max(1, ctx.radiusMiles);
    distance = c.miles <= r ? 1 - c.miles / (r * 2) : clamp(0.5 - (c.miles - r) / (r * 4));
    if (ctx.localPref === "shipped") distance = 0.5 + distance * 0.2;
  }
  const freshness = c.published_at ? decay(now - new Date(c.published_at).getTime(), 7) : 0.3;
  const quality = c.sellerRep != null ? clamp((c.sellerRep - 3) / 2) : 0.5;
  const popularity = clamp(c.demand / 3);

  const parts: Record<Part, number> = { content, collab, deal, priceFit, distance, freshness, quality, popularity };
  const score = (Object.keys(WEIGHTS) as Part[]).reduce((s, k) => s + WEIGHTS[k] * parts[k], 0);
  return { c, score, parts, reason: explain(c, parts, { cat, prod, brand, discount }) };
}

function explain(c: Candidate, parts: Record<Part, number>, d: { cat: number; prod: number; brand: number; discount: number }): string {
  const options: [number, string][] = [
    [WEIGHTS.deal * parts.deal + (d.discount >= 0.1 && parts.deal > 0 ? 0.05 : -1), `${Math.round(d.discount * 100)}% under market`],
    [WEIGHTS.content * 0.35 * d.prod + 0.01, "Like something you picked"],
    [WEIGHTS.content * 0.2 * d.brand, `${c.brand}, a brand you like`],
    [WEIGHTS.content * 0.45 * d.cat, `In ${c.categoryName}, which you follow`],
    [WEIGHTS.collab * parts.collab, "Popular with people who like what you like"],
    [WEIGHTS.popularity * parts.popularity, `${c.demand} buyer${c.demand === 1 ? "" : "s"} want one`],
    [c.miles != null && c.miles < 10 ? WEIGHTS.distance * parts.distance : -1, `${Math.max(1, Math.round(c.miles ?? 0))} mi away`],
    [parts.freshness > 0.85 ? WEIGHTS.freshness * parts.freshness : -1, "Just listed"],
  ];
  const valid = options.filter(([w, label]) => w > 0.005 && !(label.startsWith("Like something") && d.prod <= 0) && !(label.includes("a brand you like") && d.brand <= 0) && !(label.includes("which you follow") && d.cat <= 0));
  valid.sort((a, b) => b[0] - a[0]);
  return valid[0]?.[1] ?? "Worth a look";
}

/** Similarity between two candidates for diversity: same product is a duplicate, same category or brand overlaps. */
export function similarity(a: Candidate, b: Candidate) {
  if (a.product_key && a.product_key === b.product_key) return 1;
  return clamp((a.category === b.category ? 0.55 : 0) + (a.brand && a.brand === b.brand ? 0.3 : 0));
}

/** Maximal Marginal Relevance: trades relevance against similarity to what's already picked. */
export function diversify(scored: Scored[], k: number, lambda = 0.72): Scored[] {
  const pool = [...scored].sort((a, b) => b.score - a.score);
  const picked: Scored[] = [];
  while (picked.length < k && pool.length) {
    let best = 0, bestVal = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const maxSim = picked.length ? Math.max(...picked.map((p) => similarity(pool[i].c, p.c))) : 0;
      const val = lambda * pool[i].score - (1 - lambda) * maxSim;
      if (val > bestVal) { bestVal = val; best = i; }
    }
    picked.push(pool.splice(best, 1)[0]);
  }
  return picked;
}

/** Reserves every Nth slot for the best item from a category the user hasn't shown interest in yet. */
export function explore(ranked: Scored[], all: Scored[], p: Profile, every = 6): Scored[] {
  const shown = new Set(ranked.map((r) => r.c.id));
  const shownProducts = new Set(ranked.map((r) => r.c.product_key).filter(Boolean));
  const seen = new Set<string>();
  const fresh = all
    .filter((s) => !shown.has(s.c.id) && !(s.c.product_key && shownProducts.has(s.c.product_key)) && (p.category.get(s.c.category.toLowerCase()) ?? 0) <= 0)
    .sort((a, b) => b.score - a.score)
    .filter((s) => { const k = s.c.product_key ?? s.c.id; if (seen.has(k)) return false; seen.add(k); return true; });
  const out = [...ranked];
  for (let i = every - 1, j = 0; i < out.length && j < fresh.length; i += every, j++) out[i] = { ...fresh[j], reason: "Something new to try" };
  return out;
}
