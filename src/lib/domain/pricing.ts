import "server-only";
import { db } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, CONDITION_FACTOR, type Condition } from "@/lib/catalog";
import { roundStep } from "@/lib/money";

export type Confidence = "high" | "medium" | "low" | "none";
export interface Estimate {
  cents: number | null;
  lowCents: number | null;
  highCents: number | null;
  confidence: Confidence;
  sampleSize: number;
  basis: "transactions" | "reference" | "none";
  recent: { priceCents: number; condition: string; observedAt: string; source: string }[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Market value estimate. Never fabricates: with no evidence and no reference the
 * estimate is `none` and callers must say a reliable estimate is unavailable.
 */
type Obs = { price_cents: number; condition: string; observed_at: string; source: string };

/** Pure estimate from observations (newest first). */
export function estimateFromObservations(productKey: string, condition: Condition, obs: Obs[]): Estimate {
  const empty: Estimate = { cents: null, lowCents: null, highCents: null, confidence: "none", sampleSize: 0, basis: "none", recent: [] };
  const factor = CONDITION_FACTOR[condition];
  const recent = obs.slice(0, 8).map((o) => ({ priceCents: o.price_cents, condition: o.condition, observedAt: o.observed_at, source: o.source }));
  if (obs.length > 0) {
    const normalized = obs.map((o) => o.price_cents / (CONDITION_FACTOR[o.condition as Condition] ?? 1));
    const mid = median(normalized) * factor;
    const sorted = normalized.sort((a, b) => a - b);
    const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))] * factor;
    const confidence: Confidence = obs.length >= 8 ? "high" : obs.length >= 3 ? "medium" : "low";
    const spread = confidence === "high" ? 0 : confidence === "medium" ? 0.06 : 0.12;
    return {
      cents: roundStep(mid),
      lowCents: roundStep(Math.min(q(0.2), mid * (1 - spread)), "down"),
      highCents: roundStep(Math.max(q(0.8), mid * (1 + spread)), "up"),
      confidence, sampleSize: obs.length, basis: "transactions", recent,
    };
  }
  const ref = CATALOG_BY_KEY[productKey];
  if (ref) {
    const mid = ref.refCents * factor;
    return { cents: roundStep(mid), lowCents: roundStep(mid * 0.85, "down"), highCents: roundStep(mid * 1.12, "up"), confidence: "low", sampleSize: 0, basis: "reference", recent };
  }
  return empty;
}

/**
 * Market value estimate. Never fabricates: with no evidence and no reference the
 * estimate is `none` and callers must say a reliable estimate is unavailable.
 */
export async function estimateValue(productKey: string | null | undefined, condition: Condition = "good"): Promise<Estimate> {
  if (!productKey) return { cents: null, lowCents: null, highCents: null, confidence: "none", sampleSize: 0, basis: "none", recent: [] };
  const since = new Date(Date.now() - 180 * 864e5).toISOString();
  const { data } = await db().from("market_observations").select("price_cents, condition, observed_at, source")
    .eq("product_key", productKey).gte("observed_at", since).order("observed_at", { ascending: false }).limit(60);
  return estimateFromObservations(productKey, condition, data ?? []);
}

/** Many estimates with one query: same result as calling estimateValue for each pair. */
export async function estimateMany(pairs: { productKey: string | null; condition: string }[]): Promise<Estimate[]> {
  const keys = [...new Set(pairs.map((p) => p.productKey).filter(Boolean) as string[])];
  const byKey = new Map<string, Obs[]>();
  if (keys.length) {
    const since = new Date(Date.now() - 180 * 864e5).toISOString();
    const { data } = await db().from("market_observations").select("product_key, price_cents, condition, observed_at, source")
      .in("product_key", keys).gte("observed_at", since).order("observed_at", { ascending: false }).limit(keys.length * 60);
    for (const o of data ?? []) { const l = byKey.get(o.product_key!) ?? []; if (l.length < 60) l.push(o); byKey.set(o.product_key!, l); }
  }
  const memo = new Map<string, Estimate>();
  return pairs.map(({ productKey, condition }) => {
    if (!productKey) return { cents: null, lowCents: null, highCents: null, confidence: "none", sampleSize: 0, basis: "none", recent: [] };
    const k = `${productKey}|${condition}`;
    if (!memo.has(k)) memo.set(k, estimateFromObservations(productKey, condition as Condition, byKey.get(productKey) ?? []));
    return memo.get(k)!;
  });
}

export async function recordObservation(o: { productKey: string; category: string; title: string; priceCents: number; condition: string; region?: string | null; source: "platform_sale" | "listing_snapshot" }) {
  await db().from("market_observations").insert({
    product_key: o.productKey, category: o.category, title: o.title, price_cents: o.priceCents, condition: o.condition, region: o.region ?? null, source: o.source,
  });
}
