import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";
import { capRate, describeFee, platformFee, type FeeRate } from "./fees";
import { LIVE_MISSION } from "./states";
import { logActivity } from "./activity";

export type Plan = "free" | "pro";
export type Interval = "month" | "year";
/**
 * What Pro costs. Bringing your own AI halves it, and paying by the year takes 10% off either. A member who's paid out
 * every month costs $2 (Stripe's charge per seller paid) plus up to 50¢ of AI when it's ours, and Stripe keeps 3.6% + 30¢.
 * So ours leaves about $2 for hosting, and the own-AI price about breaks even: it's there to be worth the switch.
 * The prices set up in Stripe have to match these.
 */
export const PRO_PRICES = { ours: { month: 500, year: 5400 }, own: { month: 250, year: 2700 } } as const;
export const proPrice = (i: Interval, ownAi = false): number => PRO_PRICES[ownAi ? "own" : "ours"][i];
/** The sandbox has no billing provider to remember this, so its reference does. */
export const sandboxRef = (userId: string, i: Interval) => (i === "year" ? `sbx_year_${userId}` : null);
const sandboxDays = (ref: string | null) => (ref?.startsWith("sbx_year_") ? 365 : 30);
export const PLAN_LIMITS: Record<Plan, { buyingMissions: number; bulkSelling: boolean; recurringUpgrades: boolean; marketAnalysis: boolean; crossMarketScanMinutes: number }> = {
  free: { buyingMissions: 5, bulkSelling: false, recurringUpgrades: false, marketAnalysis: false, crossMarketScanMinutes: 360 },
  pro: { buyingMissions: 50, bulkSelling: true, recurringUpgrades: true, marketAnalysis: true, crossMarketScanMinutes: 60 },
};

export interface Subscription { plan: Plan; status: string; provider: string; provider_ref: string | null; provider_customer_ref: string | null; current_period_end: string | null; cancel_at_period_end: boolean }

export async function subscriptionFor(userId: string): Promise<Subscription> {
  const { data } = await db().from("subscriptions").select("*").eq("user_id", userId).maybeSingle();
  return (data as Subscription | null) ?? { plan: "free", status: "active", provider: "sandbox", provider_ref: null, provider_customer_ref: null, current_period_end: null, cancel_at_period_end: false };
}
/** Accounts older than the trial itself got theirs from this moment. */
const TRIAL_LAUNCH = Date.parse("2026-12-25T00:00:00Z");
/** When a person's free Pro trial ends. It starts at signup and is never stored, so it can't be restarted. */
export function trialEnd(createdAt: string): Date | null {
  const days = serverEnv.proTrialDays;
  return days > 0 ? new Date(Math.max(Date.parse(createdAt), TRIAL_LAUNCH) + days * 864e5) : null;
}
/** The signup times whose trials end after `from` and by `to`. No `from` means everyone who was here at launch too. */
export function trialSignupsEnding(from: number, to: number): { from: string | null; to: string } | null {
  const ms = serverEnv.proTrialDays * 864e5;
  if (ms <= 0 || to - ms < TRIAL_LAUNCH) return null;
  return { from: from - ms < TRIAL_LAUNCH ? null : new Date(from - ms).toISOString(), to: new Date(to - ms).toISOString() };
}
export interface PlanInfo { plan: Plan; paid: boolean; onTrial: boolean; trialEnds: Date | null; sub: Subscription }
export async function planInfo(userId: string): Promise<PlanInfo> {
  const [s, { data: p }] = await Promise.all([subscriptionFor(userId), db().from("profiles").select("created_at").eq("id", userId).maybeSingle()]);
  const current = !s.current_period_end || new Date(s.current_period_end) > new Date();
  const paid = s.plan === "pro" && s.status !== "canceled" && current, trialEnds = p ? trialEnd(p.created_at) : null;
  const onTrial = !paid && !!trialEnds && trialEnds > new Date();
  return { plan: paid || onTrial ? "pro" : "free", paid, onTrial, trialEnds, sub: s };
}
export const planFor = async (userId: string): Promise<Plan> => (await planInfo(userId)).plan;
/** The seller fee. Lower when the person's agent runs on their own AI provider, because we don't pay for it, and for pickups. */
export function feeForPlan(plan: Plan, ownAi = false, pickup = false): FeeRate {
  const base = plan === "pro" ? serverEnv.proFeeBps : serverEnv.platformFeeBps;
  const bps = ownAi ? Math.min(base, plan === "pro" ? serverEnv.proOwnAiFeeBps : serverEnv.ownAiFeeBps) : base;
  const rate = { bps, overBps: Math.min(bps, serverEnv.feeOverBps), tierCents: serverEnv.feeTierCents };
  return pickup ? capRate(rate, serverEnv.pickupFeeBps) : rate;
}
/**
 * Whether Amidly is off the hook for this person's AI: their own provider is in use and they haven't
 * allowed ours as a stand-in. A failing key still counts, since the agent then runs on rules, not on our AI.
 */
export const isOwnAi = (c: { provider: string; status: string; fallback_authorized: boolean } | null) =>
  !!c && ["anthropic", "openai", "gemini", "openai_compatible"].includes(c.provider) && ["active", "error"].includes(c.status) && !c.fallback_authorized;
export async function usesOwnAi(userId: string) {
  const { data } = await db().from("ai_provider_connections").select("provider, status, fallback_authorized").eq("user_id", userId).eq("is_default", true).maybeSingle();
  return isOwnAi(data);
}
export async function feeFor(userId: string, o: { pickup?: boolean } = {}): Promise<FeeRate> {
  const [plan, own] = await Promise.all([planFor(userId), usesOwnAi(userId)]);
  return feeForPlan(plan, own, o.pickup);
}

/** Sales a month, at the tier price or above, before Pro costs less than Free. */
export const proPaysOffAt = (ownAi = false) => Math.ceil(proPrice("month", ownAi) / Math.max(1, platformFee(serverEnv.feeTierCents, feeForPlan("free", ownAi)) - platformFee(serverEnv.feeTierCents, feeForPlan("pro", ownAi))));

export async function requirePro(userId: string, feature: "bulkSelling" | "recurringUpgrades" | "marketAnalysis", label: string) {
  if (!PLAN_LIMITS[await planFor(userId)][feature]) throw new HttpError(402, "pro_required", `${label} is part of Amidly Pro.`);
}
export async function assertMissionCapacity(userId: string) {
  const max = PLAN_LIMITS[await planFor(userId)].buyingMissions;
  const { count } = await db().from("missions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("kind", "buy").in("status", [...LIVE_MISSION]);
  if ((count ?? 0) >= max) throw new HttpError(402, "mission_limit", `You have ${count} active buying missions, the most your plan allows. Finish or cancel one, or move to Pro.`);
}

/** Records a plan change from the sandbox or from a verified Stripe webhook. */
export async function setSubscription(userId: string, s: Partial<Subscription> & { plan: Plan }) {
  const before = await planFor(userId);
  must(await db().from("subscriptions").upsert({ user_id: userId, ...s, updated_at: new Date().toISOString() }).select("user_id").single(), "subscription");
  const after = await planFor(userId);
  if (before !== after) await logActivity({ userId, type: "plan.changed", title: after === "pro" ? "You're on Amidly Pro" : "You're back on the Free plan", detail: `Your seller fee is now ${describeFee(await feeFor(userId))}.`, tone: after === "pro" ? "positive" : "neutral" });
}

/** Sandbox renewals: extend, or end the plan when the person asked to cancel. Returns whose ended. Stripe subscriptions renew by webhook. */
export async function renewSandboxPlans() {
  const { data } = await db().from("subscriptions").select("user_id, cancel_at_period_end, provider_ref").eq("provider", "sandbox").eq("plan", "pro").lt("current_period_end", new Date().toISOString()).limit(100);
  const ended: string[] = [];
  for (const s of data ?? []) {
    if (s.cancel_at_period_end) { await setSubscription(s.user_id, { plan: "free", status: "active", current_period_end: null, cancel_at_period_end: false }); ended.push(s.user_id); }
    else await db().from("subscriptions").update({ current_period_end: new Date(Date.now() + sandboxDays(s.provider_ref) * 864e5).toISOString() }).eq("user_id", s.user_id);
  }
  return ended;
}
