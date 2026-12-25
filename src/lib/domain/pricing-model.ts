/**
 * Price recommendation, as pure arithmetic over evidence. Every number can be traced to an input, and with no
 * evidence there is no recommendation: we say so instead of inventing one.
 */
import { CATALOG_BY_KEY, CONDITION_FACTOR, type Condition } from "@/lib/catalog";
import { roundStep } from "@/lib/money";
import { type Fee, sellerNet } from "./fees";

export type EvidenceSource = "amidly_sales" | "reference_sales" | "asking_prices" | "catalog_reference";
export const SOURCE_LABEL: Record<EvidenceSource, string> = {
  amidly_sales: "Completed Amidly sales", reference_sales: "Reference price data", asking_prices: "Current asking prices", catalog_reference: "Catalog reference price",
};
export interface PriceInput {
  productKey: string | null; condition: Condition; specs: Record<string, string | number>; defects: string[]; feeRate: Fee; sellerShippingCents: number;
  observations: { priceCents: number; condition: string; observedAt: string; platform: boolean }[];
  competing: { priceCents: number; condition: string }[];
  buyers: number;
  daysToSell: { avg: number; n: number } | null;
}
export interface PriceTier { key: "quick" | "balanced" | "max"; label: string; priceCents: number; netCents: number; days: [number, number] }
export interface Recommendation {
  available: boolean; valueCents: number | null; lowCents: number | null; highCents: number | null; tiers: PriceTier[];
  confidence: "high" | "medium" | "low" | "none"; sampleSize: number; source: EvidenceSource | null; sourceLabel: string | null; newestAt: string | null;
  factors: { label: string; effectPct: number | null; detail: string }[];
  daysBasis: "sales" | "rule_of_thumb"; feeRate: Fee;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const pct = (f: number) => Math.round((f - 1) * 100);

/** Bigger-than-standard memory or storage is worth more, but far less than it cost new. */
export function specFactor(productKey: string | null, specs: Record<string, string | number>) {
  const ref = productKey ? CATALOG_BY_KEY[productKey]?.specs : undefined;
  let f = 1; const notes: string[] = [];
  for (const [k, perDoubling, name] of [["ram_gb", 0.09, "RAM"], ["storage_gb", 0.06, "storage"]] as const) {
    const base = Number(ref?.[k]), have = Number(String(specs[k] ?? "").replace(/[^\d.]/g, ""));
    if (!base || !have || base === have) continue;
    f *= 1 + clamp(Math.log2(have / base), -2, 2) * perDoubling;
    notes.push(`${have}GB ${name} against the usual ${base}GB`);
  }
  const battery = Number(String(specs.battery_health ?? "").match(/(\d{2,3})\s*%?/)?.[1]);
  if (battery && battery <= 100 && battery < 85 && !/cycle/i.test(String(specs.battery_health))) { f *= 1 - Math.min(0.12, (85 - battery) * 0.008); notes.push(`battery at ${battery}%`); }
  return { factor: f, notes };
}
const SEVERE = /\b(crack|broken|dead|doesn'?t|does not|won'?t|not work|faulty|water|bent|missing key|burn)/i;
export function defectFactor(defects: string[]) {
  const severe = defects.filter((d) => SEVERE.test(d)).length, minor = defects.length - severe;
  return Math.max(0.55, 1 - severe * 0.15 - minor * 0.03);
}
/** Monthly price drift between the older and newer halves of the evidence. Null when there's too little to tell. */
export function monthlyTrend(obs: { price: number; at: number }[]) {
  if (obs.length < 8) return null;
  const s = [...obs].sort((a, b) => a.at - b.at), h = s.length >> 1, a = s.slice(0, h), b = s.slice(h);
  const months = (median(b.map((o) => o.at)) - median(a.map((o) => o.at))) / (30 * 864e5);
  if (months < 0.5) return null;
  return clamp((median(b.map((o) => o.price)) / median(a.map((o) => o.price)) - 1) / months, -0.12, 0.12);
}

export function recommendPrice(i: PriceInput): Recommendation {
  const good = (p: number, c: string) => p / (CONDITION_FACTOR[c as Condition] ?? 1);
  const none: Recommendation = { available: false, valueCents: null, lowCents: null, highCents: null, tiers: [], confidence: "none", sampleSize: 0, source: null, sourceLabel: null, newestAt: null, factors: [], daysBasis: "rule_of_thumb", feeRate: i.feeRate };
  const platform = i.observations.filter((o) => o.platform);
  // Real sales outrank reference data as soon as there are enough of them to be meaningful.
  const sales = platform.length >= 3 ? platform : i.observations;
  const asks = i.competing.map((c) => good(c.priceCents, c.condition));
  let base: number, source: EvidenceSource, n: number, spread: [number, number];
  if (sales.length) {
    const xs = sales.map((o) => good(o.priceCents, o.condition)).sort((a, b) => a - b);
    base = median(xs); n = xs.length; source = platform.length >= 3 ? "amidly_sales" : "reference_sales";
    const q = (p: number) => xs[Math.round(p * (xs.length - 1))] / base;
    spread = [Math.min(q(0.2), n >= 8 ? 0.97 : 0.9), Math.max(q(0.8), n >= 8 ? 1.03 : 1.1)];
  } else if (asks.length >= 3) {
    // Asking prices run above what things sell for, so they're discounted and never rated above low confidence.
    base = median(asks) * 0.93; n = asks.length; source = "asking_prices"; spread = [0.86, 1.1];
  } else if (i.productKey && CATALOG_BY_KEY[i.productKey]) { base = CATALOG_BY_KEY[i.productKey].refCents; n = 0; source = "catalog_reference"; spread = [0.85, 1.12]; }
  else return none;

  const factors: Recommendation["factors"] = [];
  const cond = CONDITION_FACTOR[i.condition];
  factors.push({ label: "Condition", effectPct: pct(cond), detail: cond === 1 ? "Priced as a good used item" : "Compared with the same item in good condition" });
  const sp = specFactor(i.productKey, i.specs);
  if (sp.notes.length) factors.push({ label: "Specs", effectPct: pct(sp.factor), detail: sp.notes.join(", ") });
  const df = defectFactor(i.defects);
  if (df !== 1) factors.push({ label: "Known defects", effectPct: pct(df), detail: `${i.defects.length} listed` });
  const trend = monthlyTrend(sales.map((o) => ({ price: good(o.priceCents, o.condition), at: new Date(o.observedAt).getTime() })));
  if (trend !== null && Math.abs(trend) >= 0.005) factors.push({ label: "Price trend", effectPct: Math.round(trend * 100), detail: trend < 0 ? "Losing value each month" : "Gaining value each month" });
  const ratio = i.buyers / Math.max(1, i.competing.length);
  const demand = i.buyers === 0 ? 1 : clamp(1 + (ratio - 1) * 0.02, 0.96, 1.06);
  factors.push({ label: "Demand", effectPct: pct(demand) || null, detail: `${i.buyers} ${i.buyers === 1 ? "buyer" : "buyers"} looking, ${i.competing.length} similar ${i.competing.length === 1 ? "listing" : "listings"}` });

  const value = base * cond * sp.factor * df * (1 + (trend ?? 0)) * demand;
  const adjusted = sp.notes.length > 0 || df !== 1;
  let confidence: Recommendation["confidence"] = source === "catalog_reference" || source === "asking_prices" ? "low" : n >= 8 ? "high" : n >= 3 ? "medium" : "low";
  if (confidence === "high" && (source !== "amidly_sales" || adjusted)) confidence = "medium";

  const typical = i.daysToSell && i.daysToSell.n >= 3 ? i.daysToSell.avg : null;
  const mid = typical ?? clamp(14 / Math.max(0.5, ratio || 0.5), 5, 28);
  const range = (f: number): [number, number] => [Math.max(1, Math.round(mid * f * 0.6)), Math.max(2, Math.round(mid * f * 1.5))];
  // The top tier never goes past the best competing offer by more than 10%, because nobody would pick it.
  const bestAsk = asks.length ? Math.min(...asks) * cond * sp.factor * df : null;
  const cap = bestAsk && asks.length >= 3 ? bestAsk * 1.1 : Infinity;
  const mk = (key: PriceTier["key"], label: string, f: number, d: number): PriceTier => {
    const priceCents = Math.max(100, roundStep(Math.max(500, key === "max" ? Math.min(value * f, Math.max(cap, value)) : value * f)));
    return { key, label, priceCents, netCents: sellerNet(priceCents, i.feeRate, i.sellerShippingCents), days: range(d) };
  };
  return {
    available: true, valueCents: roundStep(value), lowCents: roundStep(value * spread[0], "down"), highCents: roundStep(value * spread[1], "up"),
    tiers: [mk("quick", "Sell quickly", 0.92, 0.4), mk("balanced", "Balanced", 1.03, 1), mk("max", "Maximize value", 1.12, 2)],
    confidence, sampleSize: n, source, sourceLabel: SOURCE_LABEL[source], newestAt: sales[0]?.observedAt ?? null, factors, daysBasis: typical ? "sales" : "rule_of_thumb", feeRate: i.feeRate,
  };
}

export interface RepriceSignals { priceCents: number; valueCents: number | null; lowestCompetingCents: number | null; competing: number; daysListed: number; views: number; negotiations: number; failedNegotiations: number; bestFailedOfferCents: number | null; deadlineDays: number | null; minPriceCents: number }
/** Repricing advice from what actually happened to a listing. Suggests only prices the seller's minimum allows. */
export function repriceAdvice(s: RepriceSignals): { priceCents: number; reason: string } | null {
  const suggest = (raw: number, reason: string) => { const p = Math.max(s.minPriceCents, roundStep(raw, "down")); return p < s.priceCents * 0.985 ? { priceCents: p, reason } : null; };
  if (s.deadlineDays !== null && s.deadlineDays <= 5) { const r = suggest(s.priceCents * 0.92, s.deadlineDays <= 1 ? "Your deadline is a day away." : `Your deadline is ${Math.ceil(s.deadlineDays)} days away.`); if (r) return r; }
  if (s.failedNegotiations >= 2 && s.bestFailedOfferCents) { const r = suggest(Math.max(s.bestFailedOfferCents * 1.04, s.priceCents * 0.88), `${s.failedNegotiations} negotiations ended without a deal, and price was the gap.`); if (r) return r; }
  if (s.competing >= 2 && s.lowestCompetingCents && s.priceCents > s.lowestCompetingCents * 1.08) { const r = suggest(s.lowestCompetingCents * 1.02, `${s.competing} similar items are listed for less.`); if (r) return r; }
  if (s.valueCents && s.priceCents > s.valueCents * 1.15) { const r = suggest(s.valueCents * 1.05, "Your asking price is well above what this usually sells for."); if (r) return r; }
  if (s.daysListed >= 7 && s.negotiations === 0 && s.views < 15) return suggest(s.priceCents * 0.95, `No buyer has made an offer in ${Math.floor(s.daysListed)} days.`);
  return null;
}

/** Applies a seller's own reduction rule. Never goes below their minimum price or past the total cut they authorized. */
export function nextReduction(i: { priceCents: number; stepPct: number; originalCents: number; maxReductionPct: number; minPriceCents: number }) {
  const floor = Math.max(i.minPriceCents, Math.ceil(i.originalCents * (1 - i.maxReductionPct / 100)));
  const next = Math.max(floor, roundStep(i.priceCents * (1 - i.stepPct / 100), "down"));
  return next < i.priceCents ? next : null;
}
