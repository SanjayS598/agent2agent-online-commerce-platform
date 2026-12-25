import "server-only";
import { db } from "@/lib/supabase/admin";
import { logActivity, notify } from "./activity";
import { emit } from "./events";
import { describeFee } from "./fees";
import { feeFor, planInfo, trialSignupsEnding } from "./plans";
import { syncFloorsFor } from "./selling";

const DAY = 864e5;
export const trialDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/**
 * Hourly: warns people whose trial ends within three days, and settles the ones that just ended. The plan itself
 * needs no job, since planFor reads the clock. The dedupe keys make each message a one-off however often this runs.
 */
export async function sweepTrials() {
  const now = Date.now();
  for (const [kind, from, to] of [["ending", now, now + 3 * DAY], ["ended", now - 3 * DAY, now]] as const) {
    const range = trialSignupsEnding(from, to);
    if (!range) continue;
    let q = db().from("profiles").select("id").lte("created_at", range.to).order("created_at", { ascending: false }).limit(1000);
    if (range.from) q = q.gt("created_at", range.from);
    for (const p of (await q).data ?? []) await emit("trial.notice", { user_id: p.id, kind }, { dedupeKey: `trial:${kind}:${p.id}` });
  }
}

export async function onTrialNotice(userId: string, kind: "ending" | "ended") {
  const i = await planInfo(userId);
  if (i.paid || !i.trialEnds) return; // they kept Pro
  if (kind === "ending") {
    if (!i.onTrial) return;
    return notify({ userId, priority: "important", title: `Your Pro trial ends ${trialDate(i.trialEnds)}`, body: "You'll move to Free and won't be charged. Keep Pro if you'd like the lower fee.", link: "/pro", groupKey: "trial" });
  }
  if (i.onTrial) return;
  await syncFloorsFor(userId); // the fee went up, so the lowest price that still pays their minimum did too
  const { data } = await db().from("listings").select("price_cents, listing_private(min_price_cents)").eq("seller_user_id", userId).eq("status", "active").limit(500);
  const stuck = (data ?? []).filter((l) => { const lp = Array.isArray(l.listing_private) ? l.listing_private[0] : l.listing_private; return lp && lp.min_price_cents > l.price_cents; }).length;
  const fee = `Your seller fee is now ${describeFee(await feeFor(userId))}. You still receive at least the minimum you set.`;
  const fix = stuck ? ` ${stuck === 1 ? "One listing is" : `${stuck} listings are`} now priced too low to pay your minimum, so raise the price or lower the minimum.` : "";
  await logActivity({ userId, type: "plan.changed", title: "Your Pro trial ended", detail: fee + fix, tone: "neutral" });
  await notify({ userId, priority: "important", title: "Your Pro trial ended", body: `You're on Free and weren't charged. ${fee}${fix}`, link: stuck ? "/listings" : "/pro", groupKey: "trial" });
}
