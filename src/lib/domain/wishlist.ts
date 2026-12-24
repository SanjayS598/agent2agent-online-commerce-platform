import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, conditionRank, identifyProduct, guessCategory, type Condition } from "@/lib/catalog";
import { HttpError } from "@/lib/errors";
import { searchListings } from "@/lib/server/queries";
import { usd } from "@/lib/money";
import { estimateValue } from "./pricing";
import { createBuyMission } from "./missions";
import { logActivity, notify } from "./activity";
import { emit } from "./events";

export interface WishlistItem {
  id: string; user_id: string; title: string; query: string; listing_id: string | null; product_key: string | null; category: string | null; min_condition: Condition;
  target_cents: number | null; baseline_cents: number | null; last_price_cents: number | null; last_value_cents: number | null; seen_listing_ids: string[];
  last_alert: string | null; last_alert_at: string | null; mission_id: string | null; status: string; checked_at: string | null; created_at: string;
}

export async function addToWishlist(userId: string, w: { listingId?: string | null; title?: string; targetCents?: number | null; minCondition?: Condition }) {
  let row: Record<string, unknown>;
  if (w.listingId) {
    const { data: l } = await db().from("listings").select("id, title, product_key, category, price_cents, condition, seller_user_id, status").eq("id", w.listingId).maybeSingle();
    if (!l || l.status === "draft") throw new HttpError(404, "not_found", "Listing not found");
    if (l.seller_user_id === userId) throw new HttpError(400, "own_listing", "That's your own listing.");
    row = { listing_id: l.id, title: l.title, query: l.title, product_key: l.product_key, category: l.category, baseline_cents: l.price_cents, last_price_cents: l.price_cents, min_condition: l.condition, seen_listing_ids: [l.id] };
  } else {
    const title = w.title?.trim();
    if (!title) throw new HttpError(400, "title_required", "Say what you want to keep an eye on.");
    const p = identifyProduct(title)?.product;
    row = { title, query: title, product_key: p?.key ?? null, category: p?.category ?? guessCategory(title) ?? null, min_condition: w.minCondition ?? "fair" };
  }
  const value = await estimateValue(row.product_key as string | null, row.min_condition as Condition);
  const ins = await db().from("wishlist_items").insert({ ...row, user_id: userId, target_cents: w.targetCents ?? null, last_value_cents: value.cents }).select("id").single();
  if (ins.error?.code === "23505") throw new HttpError(409, "already_saved", "That's already on your wishlist.");
  const { id } = must(ins, "wishlist");
  await emit("wishlist.scan", { id }, { delayMs: 500 });
  return id as string;
}

export async function convertToMission(userId: string, id: string, maxTotalCents: number) {
  const { data: w } = await db().from("wishlist_items").select("*").eq("id", id).eq("user_id", userId).eq("status", "watching").maybeSingle();
  if (!w) throw new HttpError(404, "not_found", "Wishlist item not found");
  const { mission } = await createBuyMission(userId, { title: w.title, query: w.query, productKey: w.product_key, category: w.category, maxTotalCents, minCondition: w.min_condition });
  await db().from("wishlist_items").update({ status: "converted", mission_id: mission.id }).eq("id", id);
  return mission.id;
}

/** What changed for something a person is watching. Returns the single most useful alert, or null. */
export function wishlistAlert(i: { lastPrice: number | null; price: number | null; target: number | null; newMatches: number; bestNew: number | null; value: number | null; lastValue: number | null }) {
  if (i.price !== null && i.lastPrice !== null && i.price < i.lastPrice) return { kind: "price_drop", text: `Price dropped from ${usd(i.lastPrice)} to ${usd(i.price)}` };
  if (i.bestNew !== null && i.target !== null && i.bestNew <= i.target) return { kind: "in_budget", text: `One is listed at ${usd(i.bestNew)}, inside your ${usd(i.target)} target` };
  if (i.bestNew !== null && i.value !== null && i.bestNew <= i.value * 0.88) return { kind: "good_price", text: `One is listed at ${usd(i.bestNew)}. They usually sell for about ${usd(i.value)}` };
  if (i.newMatches > 0) return { kind: "new_match", text: `${i.newMatches} new ${i.newMatches === 1 ? "listing matches" : "listings match"}` };
  if (i.value !== null && i.lastValue !== null && i.value <= i.lastValue * 0.93) return { kind: "value_down", text: `The usual price fell from ${usd(i.lastValue)} to ${usd(i.value)}` };
  return null;
}

export async function scanWishlists(only?: string) {
  let q = db().from("wishlist_items").select("*").eq("status", "watching").order("checked_at", { ascending: true, nullsFirst: true }).limit(200);
  if (only) q = q.eq("id", only);
  for (const w of ((await q).data ?? []) as WishlistItem[]) {
    const [saved, found, value] = await Promise.all([
      w.listing_id ? db().from("listings").select("price_cents, status").eq("id", w.listing_id).maybeSingle().then((r) => r.data) : null,
      searchListings({ q: w.product_key ? CATALOG_BY_KEY[w.product_key]?.title ?? w.query : w.query, category: w.category, limit: 20 }),
      estimateValue(w.product_key, w.min_condition),
    ]);
    const matches = found.filter((l) => l.seller_user_id !== w.user_id && conditionRank(l.condition as Condition) >= conditionRank(w.min_condition) && (!w.product_key || l.product_key === w.product_key));
    const fresh = matches.filter((l) => !w.seen_listing_ids.includes(l.id));
    const price = saved?.status === "active" ? saved.price_cents : null;
    // The first look at a new entry is a baseline, except for something already inside the target.
    const first = !w.checked_at;
    const best = fresh.length ? fresh.reduce((a, b) => (a.price_cents <= b.price_cents ? a : b)) : null;
    const alert = wishlistAlert({ lastPrice: w.last_price_cents, price, target: w.target_cents, newMatches: first ? 0 : fresh.length, bestNew: best && (!first || (w.target_cents && best.price_cents <= w.target_cents)) ? best.price_cents : null, value: value.cents, lastValue: w.last_value_cents });
    await db().from("wishlist_items").update({
      checked_at: new Date().toISOString(), last_price_cents: price ?? w.last_price_cents, seen_listing_ids: [...new Set([...w.seen_listing_ids, ...matches.map((m) => m.id)])].slice(-200),
      ...(first || alert?.kind === "value_down" ? { last_value_cents: value.cents } : {}), ...(alert ? { last_alert: alert.text, last_alert_at: new Date().toISOString() } : {}),
    }).eq("id", w.id);
    if (!alert) continue;
    const link = alert.kind === "price_drop" && w.listing_id ? `/marketplace/${w.listing_id}` : best ? `/marketplace/${best.id}` : "/wishlist";
    await logActivity({ userId: w.user_id, type: "wishlist.alert", title: `${w.title}: ${alert.text}`, tone: "positive", refs: { href: link } });
    await notify({ userId: w.user_id, priority: "info", category: "opportunity", title: w.title, body: `${alert.text}.`, link, groupKey: `wish:${w.id}` });
  }
}
