import "server-only";
import { db } from "@/lib/supabase/admin";
import { CONDITION_FACTOR, type Condition } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { estimateValue } from "./pricing";
import { logActivity } from "./activity";
import { OPEN_NEGOTIATION } from "./states";

export interface Opportunity {
  kind: "underpriced" | "matches_interest" | "expiring_negotiation" | "bundle" | "upgrade" | "attractive_demand";
  title: string;
  detail: string;
  href: string;
  listingId?: string;
  savingsCents?: number;
  score: number;
}

/** Personalised, explainable opportunities computed from authorised preferences and inventory. */
export async function personalizedOpportunities(userId: string, limit = 12): Promise<Opportunity[]> {
  const [{ data: prefs }, { data: listings }, { data: negs }, { data: inv }] = await Promise.all([
    db().from("agent_preferences").select("kind, value").eq("user_id", userId),
    db().from("listings").select("id, title, price_cents, product_key, category, brand, condition, seller_user_id, published_at").eq("status", "active").neq("seller_user_id", userId).order("published_at", { ascending: false }).limit(150),
    db().from("negotiations").select("id, listing_id, expires_at, buyer_user_id, status").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).in("status", OPEN_NEGOTIATION),
    db().from("inventory_items").select("id, title, product_key, condition, estimated_value_cents").eq("user_id", userId).is("archived_at", null).limit(50),
  ]);
  const cats = new Set((prefs ?? []).filter((p) => p.kind === "category" || p.kind === "interest").map((p) => p.value.toLowerCase()));
  const brands = new Set((prefs ?? []).filter((p) => p.kind === "brand").map((p) => p.value.toLowerCase()));
  const rejected = new Set((prefs ?? []).filter((p) => p.kind === "rejected").map((p) => p.value));
  const out: Opportunity[] = [];
  // Price every distinct (product, condition) once, all in parallel, instead of one round trip per row.
  const memo = new Map<string, ReturnType<typeof estimateValue>>();
  const estimate = (key: string | null, c: string) => { const k = `${key}|${c}`; if (!memo.has(k)) memo.set(k, estimateValue(key, c as Condition)); return memo.get(k)!; };
  const [lEst, iEst] = await Promise.all([
    Promise.all((listings ?? []).map((l) => estimate(l.product_key, l.condition))),
    Promise.all((inv ?? []).map((i) => estimate(i.product_key, i.condition))),
  ]);
  for (const [idx, l] of (listings ?? []).entries()) {
    if (rejected.has(l.id)) continue;
    const est = lEst[idx];
    const interest = cats.has(l.category) || (l.brand && brands.has(l.brand.toLowerCase()));
    if (est.cents && est.confidence !== "none" && l.price_cents <= est.cents * 0.87) {
      out.push({ kind: "underpriced", title: `${l.title} listed ${Math.round((1 - l.price_cents / est.cents) * 100)}% below market`, detail: `${usd(l.price_cents)} vs. est. ${usd(est.cents)} (${est.confidence} confidence)`, href: `/marketplace/${l.id}`, listingId: l.id, savingsCents: est.cents - l.price_cents, score: 0.8 + (interest ? 0.15 : 0) });
    } else if (interest) {
      out.push({ kind: "matches_interest", title: l.title, detail: `Matches your interest in ${l.brand ?? l.category}`, href: `/marketplace/${l.id}`, listingId: l.id, score: 0.5 });
    }
  }
  for (const n of negs ?? []) {
    const left = new Date(n.expires_at).getTime() - Date.now();
    if (left < 6 * 3600e3) out.push({ kind: "expiring_negotiation", title: "A negotiation expires soon", detail: `${Math.max(1, Math.round(left / 3600e3))}h left`, href: `/negotiations/${n.id}`, score: 0.9 });
  }
  for (const [idx, it] of (inv ?? []).entries()) {
    const est = iEst[idx];
    if (est.cents && it.estimated_value_cents && est.cents > it.estimated_value_cents * 1.12 && est.confidence !== "none") {
      out.push({ kind: "attractive_demand", title: `${it.title} is worth more now`, detail: `Est. ${usd(est.cents)}, up from ${usd(it.estimated_value_cents)}`, href: `/inventory/${it.id}`, score: 0.6 });
    }
  }
  // Bundle: one seller with 2+ items in your interests.
  const bySeller = new Map<string, typeof listings>();
  for (const l of listings ?? []) if (cats.has(l.category)) bySeller.set(l.seller_user_id, [...(bySeller.get(l.seller_user_id) ?? []), l]);
  for (const [, ls] of bySeller) if (ls && ls.length >= 2) {
    out.push({ kind: "bundle", title: `Bundle: ${ls.slice(0, 2).map((x) => x.title).join(" + ")}`, detail: `Same seller — bundling usually saves 8–12% and one shipment`, href: `/marketplace/${ls[0].id}`, score: 0.55 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Background scan: surfaces only notable opportunities into the activity feed (deduped per day). */
export async function scanOpportunities() {
  const { data: users } = await db().from("profiles").select("id").is("suspended_at", null).not("onboarding_completed_at", "is", null).limit(500);
  const day = new Date().toISOString().slice(0, 10);
  for (const u of users ?? []) {
    const ops = (await personalizedOpportunities(u.id, 3)).filter((o) => o.kind === "underpriced");
    for (const o of ops) {
      const key = `${day}:${o.listingId}`;
      const { data: seen } = await db().from("agent_events").select("id").eq("user_id", u.id).eq("type", "opportunity.underpriced").contains("refs", { key }).maybeSingle();
      if (seen) continue;
      await logActivity({ userId: u.id, type: "opportunity.underpriced", title: o.title, detail: o.detail, tone: "positive", refs: { key, listing_id: o.listingId, href: o.href } });
    }
  }
}

export const conditionAdjusted = (cents: number, from: Condition, to: Condition) => Math.round((cents / CONDITION_FACTOR[from]) * CONDITION_FACTOR[to]);
