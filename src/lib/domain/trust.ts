import "server-only";
import { createHmac } from "node:crypto";
import { db, must } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";
import { usd } from "@/lib/money";
import { logActivity, notify } from "./activity";

/** Serial numbers are stored only as keyed hashes: enough to spot a reported or repeated item, useless if leaked. */
export const serialHash = (serial: string) => createHmac("sha256", serverEnv.encryptionKey).update(`serial:${serial.toUpperCase().replace(/[^A-Z0-9]/g, "")}`).digest("hex");

export async function flagRisk(f: { code: string; score: number; detail: string; userId?: string; listingId?: string; transactionId?: string }) {
  const { error } = await db().from("risk_flags").insert({ code: f.code, score: f.score, detail: f.detail, user_id: f.userId ?? null, listing_id: f.listingId ?? null, transaction_id: f.transactionId ?? null });
  if (error && error.code !== "23505") throw new Error(error.message);
}

/** Checks that must pass before an item can be offered for sale. */
export async function screenListing(userId: string, d: { title: string; condition: string; itemId?: string | null; serial?: string | null; confirmDuplicate?: boolean; ignoreListingId?: string }) {
  const hash = d.serial && d.serial.replace(/[^a-z0-9]/gi, "").length >= 5 ? serialHash(d.serial) : null;
  if (hash) {
    const { data: stolen } = await db().from("stolen_serials").select("serial_hash").eq("serial_hash", hash).maybeSingle();
    if (stolen) {
      await flagRisk({ code: "stolen_serial", score: 10, detail: `Tried to list "${d.title}" with a serial number reported stolen.`, userId });
      throw new HttpError(422, "reported_item", "This serial number was reported to us, so the item can't be listed. Contact support if that's a mistake.");
    }
    const { data: same } = await db().from("listing_private").select("listing_id, listings!inner(status)").eq("serial_hash", hash).in("listings.status", ["active", "reserved"]).neq("listing_id", d.ignoreListingId ?? "00000000-0000-0000-0000-000000000000").limit(1);
    if (same?.length) throw new HttpError(409, "duplicate_serial", "An item with this serial number is already listed.");
  }
  if (!d.itemId && !d.confirmDuplicate) {
    const { data: dup } = await db().from("listings").select("id").eq("seller_user_id", userId).eq("condition", d.condition).ilike("title", d.title.replace(/[%_\\]/g, "\\$&")).in("status", ["active", "reserved", "draft"]).limit(1);
    if (dup?.length) throw new HttpError(409, "possible_duplicate", "You already have a listing with this title and condition.");
  }
  return hash;
}

/** Signals a person should look at. Nothing here blocks a listing by itself. */
export async function assessListingRisk(l: { id: string; seller_user_id: string; title: string; price_cents: number }, valueCents: number | null) {
  if (valueCents && valueCents >= 20000 && l.price_cents < valueCents * 0.45) await flagRisk({ code: "price_far_below_market", score: 3, detail: `${l.title} at ${usd(l.price_cents)}, worth about ${usd(valueCents)}.`, listingId: l.id });
  const { data: p } = await db().from("profiles").select("created_at, verification_status").eq("id", l.seller_user_id).single();
  if (p && p.verification_status !== "verified" && Date.now() - new Date(p.created_at).getTime() < 2 * 864e5 && l.price_cents >= 100000) await flagRisk({ code: "new_seller_high_value", score: 2, detail: `${l.title} at ${usd(l.price_cents)} from an account under two days old.`, listingId: l.id });
}

export async function reportListing(userId: string, r: { listingId: string; kind: string; details: string; serial?: string | null }) {
  const { data: l } = await db().from("listings").select("id, title, seller_user_id").eq("id", r.listingId).maybeSingle();
  if (!l) throw new HttpError(404, "not_found", "Listing not found");
  if (l.seller_user_id === userId) throw new HttpError(400, "own_listing", "That's your own listing.");
  const ins = await db().from("reports").insert({ reporter_user_id: userId, listing_id: l.id, reported_user_id: l.seller_user_id, kind: r.kind, details: r.details, serial_hash: r.serial ? serialHash(r.serial) : null }).select("id").single();
  if (ins.error?.code === "23505") throw new HttpError(409, "already_reported", "You already reported this. We're looking at it.");
  must(ins, "report");
  // Several independent reports hide a listing until a person has looked at it.
  const { data: open } = await db().from("reports").select("reporter_user_id").eq("listing_id", l.id).in("status", ["open", "reviewing"]);
  if (new Set((open ?? []).map((o) => o.reporter_user_id)).size >= 3) await db().from("listings").update({ flagged: true, flag_reason: "Under review after several reports" }).eq("id", l.id);
  return { ok: true };
}

export async function resolveReport(reportId: string, adminId: string, action: "actioned" | "dismissed", resolution: string) {
  const { data: r } = await db().from("reports").update({ status: action, resolution, handled_by: adminId, resolved_at: new Date().toISOString() }).eq("id", reportId).in("status", ["open", "reviewing"]).select("*").maybeSingle();
  if (!r) throw new HttpError(409, "already_handled", "This report was already handled.");
  if (action === "actioned" && r.kind === "stolen" && r.serial_hash) await db().from("stolen_serials").upsert({ serial_hash: r.serial_hash, report_id: r.id }, { ignoreDuplicates: true });
  await notify({ userId: r.reporter_user_id, priority: "info", title: "We reviewed your report", body: action === "actioned" ? "Thanks. We took action on it." : "We looked into it and found no problem with the listing." });
}

export async function requestVerification(userId: string) {
  const { data } = await db().from("profiles").update({ verification_status: "pending" }).eq("id", userId).in("verification_status", ["unverified", "rejected"]).select("id");
  if (!data?.length) throw new HttpError(409, "not_needed", "You're already verified, or we're still reviewing your request.");
  await logActivity({ userId, type: "account.verification", title: "Verification requested", detail: "Our team reviews your account history and details." });
}
export async function decideVerification(userId: string, ok: boolean) {
  await db().from("profiles").update({ verification_status: ok ? "verified" : "rejected", verified_at: ok ? new Date().toISOString() : null }).eq("id", userId);
  await notify({ userId, priority: "important", title: ok ? "You're verified" : "We couldn't verify you yet", body: ok ? "Buyers now see a verified mark on your profile and listings." : "You can ask again once you've completed a few transactions.", link: "/settings" });
}

export interface Reputation { rating: number; reviews: number; completed: number; failedCommitments: number; disputeRate: number; negotiationReliability: number | null; fulfillmentReliability: number | null; violations: number }
/** Agent track record, from what actually happened. Rates are null until there's enough history to mean anything. */
export async function reputationFor(userId: string): Promise<Reputation> {
  const mine = `buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`;
  const [{ data: tx }, { data: reviews }, { data: negs }, { count: violations }] = await Promise.all([
    db().from("transactions").select("status, status_reason, seller_user_id, buyer_user_id, paid_at, shipped_at, delivered_at").or(mine).limit(1000),
    db().from("reviews").select("rating").eq("reviewee_user_id", userId),
    db().from("negotiations").select("status").or(mine).in("status", ["ACCEPTED", "REJECTED", "EXPIRED", "WITHDRAWN", "CANCELED"]).limit(1000),
    db().from("reports").select("id", { count: "exact", head: true }).eq("reported_user_id", userId).eq("status", "actioned"),
  ]);
  const t = tx ?? [], done = t.filter((x) => x.status === "COMPLETED").length;
  const failed = t.filter((x) => x.status === "CANCELED" && ((x.buyer_user_id === userId && /buyer declined|payment/i.test(x.status_reason ?? "")) || (x.seller_user_id === userId && /seller declined/i.test(x.status_reason ?? "")))).length;
  const paid = t.filter((x) => x.paid_at), sold = paid.filter((x) => x.seller_user_id === userId && (x.shipped_at || x.delivered_at || Date.now() - new Date(x.paid_at!).getTime() > 5 * 864e5));
  const n = negs ?? [];
  return {
    rating: reviews?.length ? Number((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1)) : 5, reviews: reviews?.length ?? 0, completed: done, failedCommitments: failed,
    disputeRate: paid.length ? paid.filter((x) => x.status === "DISPUTED" || x.status === "REFUNDED").length / paid.length : 0,
    negotiationReliability: n.length >= 3 ? 1 - n.filter((x) => x.status === "EXPIRED").length / n.length : null,
    fulfillmentReliability: sold.length >= 3 ? sold.filter((x) => { const at = x.shipped_at ?? x.delivered_at; return at && new Date(at).getTime() - new Date(x.paid_at!).getTime() < 5 * 864e5; }).length / sold.length : null,
    violations: violations ?? 0,
  };
}
