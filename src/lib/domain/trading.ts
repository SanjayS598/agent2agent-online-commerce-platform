import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { emit } from "./events";
import { logActivity, notify } from "./activity";
import { estimateValue } from "./pricing";
import { agentFor } from "./missions";
import { paymentProvider } from "@/lib/payments/provider";
import type { Condition } from "@/lib/catalog";

/**
 * Multi-party trading. A trade mission offers one owned item and wants another.
 * The matcher finds 2- and 3-cycles, values each item from market evidence,
 * proposes cash adjustments, and only executes after *every* participant
 * conditionally commits. Any rejection dissolves the whole cycle.
 */

export async function createTradeMission(userId: string, t: { giveItemId: string; wantTitle: string; wantProductKey?: string | null; maxCashCents: number; instruction?: string }) {
  const agent = await agentFor(userId);
  const item = must(await db().from("inventory_items").select("*").eq("id", t.giveItemId).single(), "item");
  if (item.user_id !== userId) throw Object.assign(new Error("forbidden"), { status: 403 });
  if (item.never_sell) throw Object.assign(new Error("You marked this item as never sell. Change that in your inventory first."), { status: 409 });
  const mission = must(await db().from("missions").insert({
    user_id: userId, agent_id: agent.id, kind: "trade", title: `Trade ${item.title} for ${t.wantTitle}`, instruction: t.instruction ?? null,
    status: "SEARCHING", budget_cents: t.maxCashCents, params: { give_item_id: item.id, want_title: t.wantTitle, want_product_key: t.wantProductKey ?? null },
  }).select("*").single(), "mission");
  // Trade intent participates in demand but never auto-negotiates for cash.
  await db().from("buying_intents").insert({
    user_id: userId, agent_id: agent.id, mission_id: mission.id, title: t.wantTitle, query: t.wantTitle, product_key: t.wantProductKey ?? null,
    category: item.category, is_public_demand: true,
  });
  if (item.visibility === "private") await db().from("inventory_items").update({ visibility: "discoverable" }).eq("id", item.id);
  await logActivity({ userId, agentId: agent.id, type: "mission.created", title: `Trade mission: ${item.title} → ${t.wantTitle}`, detail: `Up to ${usd(t.maxCashCents)} cash adjustment authorized.`, refs: { mission_id: mission.id } });
  await emit("trade.discover", {}, { delayMs: 500, dedupeKey: `trade:${Math.floor(Date.now() / 15000)}` });
  return mission;
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
function wants(want: { title: string; key: string | null }, item: { title: string; product_key: string | null }) {
  if (want.key && item.product_key) return want.key === item.product_key;
  const a = words(want.title), b = words(item.title);
  const inter = [...a].filter((w) => b.has(w)).length;
  return inter / Math.max(1, a.size) >= 0.6;
}

interface Node { missionId: string; userId: string; itemId: string; itemTitle: string; productKey: string | null; condition: Condition; want: { title: string; key: string | null }; maxCash: number; value: number }

export async function discoverTradeCycles() {
  const { data: missions } = await db().from("missions").select("id, user_id, budget_cents, params").eq("kind", "trade").eq("status", "SEARCHING").limit(500);
  if (!missions?.length) return 0;
  const nodes: Node[] = [];
  for (const m of missions) {
    const p = m.params as { give_item_id: string; want_title: string; want_product_key: string | null };
    const { data: it } = await db().from("inventory_items").select("id, title, product_key, condition, archived_at").eq("id", p.give_item_id).maybeSingle();
    if (!it || it.archived_at) continue;
    const est = await estimateValue(it.product_key, it.condition as Condition);
    if (!est.cents) continue; // cannot value fairly without evidence
    nodes.push({ missionId: m.id, userId: m.user_id, itemId: it.id, itemTitle: it.title, productKey: it.product_key, condition: it.condition as Condition, want: { title: p.want_title, key: p.want_product_key }, maxCash: m.budget_cents ?? 0, value: est.cents });
  }
  const edge = (a: Node, b: Node) => a.userId !== b.userId && wants(a.want, { title: b.itemTitle, product_key: b.productKey });
  // Cash adjustments run in the sandbox only: with real payments on, agents propose even swaps.
  const cashAllowed = paymentProvider().id === "sandbox";
  const used = new Set<string>();
  let created = 0;
  const tryCycle = async (cycle: Node[]) => {
    if (cycle.some((c) => used.has(c.missionId))) return;
    // participant i receives item of cycle[i+1]; pays (value_in - value_out)
    const legs = cycle.map((giver, i) => {
      const receiver = cycle[(i - 1 + cycle.length) % cycle.length];
      return { giver, receiver };
    });
    for (const p of cycle) {
      const incoming = legs.find((l) => l.receiver.missionId === p.missionId)!.giver.value;
      if (incoming - p.value > p.maxCash || (!cashAllowed && incoming !== p.value)) return; // exceeds that participant's authorized cash
    }
    const cyc = must(await db().from("trade_cycles").insert({ summary: cycle.map((c) => c.itemTitle).join(" → ") + " → ↺" }).select("id").single(), "cycle");
    for (const l of legs) {
      const receiverPays = l.giver.value - l.receiver.value;
      await db().from("trade_legs").insert({ cycle_id: cyc.id, giver_user_id: l.giver.userId, receiver_user_id: l.receiver.userId, item_id: l.giver.itemId, item_value_cents: l.giver.value, cash_adjustment_cents: Math.max(0, receiverPays) });
    }
    for (const p of cycle) {
      used.add(p.missionId);
      const gets = legs.find((l) => l.receiver.missionId === p.missionId)!.giver;
      const cash = gets.value - p.value;
      await db().from("missions").update({ status: "AWAITING_APPROVAL" }).eq("id", p.missionId);
      await db().from("approvals").insert({
        user_id: p.userId, kind: "trade", title: `Trade proposal: your ${p.itemTitle} for ${gets.itemTitle}`, mission_id: p.missionId,
        summary: `${cycle.length === 2 ? "Direct trade" : `${cycle.length}-way trade`} found by agents. Values: yours ${usd(p.value)}, theirs ${usd(gets.value)}. ${cash > 0 ? `You add ${usd(cash)}.` : cash < 0 ? `You receive ${usd(-cash)}.` : "Even swap."} Executes only if every party accepts.`,
        payload: { cycle_id: cyc.id, gives: p.itemTitle, gets: gets.itemTitle, cash_cents: cash, participants: cycle.length },
        expires_at: new Date(Date.now() + 24 * 3600e3).toISOString(),
      });
      await notify({ userId: p.userId, priority: "action", title: "Your agent found a trade", body: `${p.itemTitle} → ${gets.itemTitle}${cash ? ` (${cash > 0 ? "+" : "−"}${usd(Math.abs(cash))})` : ""}`, link: "/missions" });
    }
    created++;
  };
  for (const a of nodes) for (const b of nodes) {
    if (edge(a, b) && edge(b, a)) await tryCycle([a, b]);
  }
  for (const a of nodes) for (const b of nodes) for (const c of nodes) {
    if (new Set([a.userId, b.userId, c.userId]).size === 3 && edge(a, b) && edge(b, c) && edge(c, a)) await tryCycle([a, b, c]);
  }
  return created;
}

export async function decideTrade(approvalId: string, userId: string, accept: boolean) {
  const a = must(await db().from("approvals").select("*").eq("id", approvalId).single(), "approval");
  if (a.user_id !== userId || a.kind !== "trade" || a.status !== "pending") throw Object.assign(new Error("not allowed"), { status: 403 });
  const cycleId = a.payload.cycle_id as string;
  await db().from("approvals").update({ status: accept ? "approved" : "rejected", decided_at: new Date().toISOString() }).eq("id", a.id);
  await db().from("trade_legs").update({ giver_decision: accept ? "accepted" : "rejected" }).eq("cycle_id", cycleId).eq("giver_user_id", userId);
  const { data: legs } = await db().from("trade_legs").select("*").eq("cycle_id", cycleId);
  const parts = [...new Set((legs ?? []).map((l) => l.giver_user_id))];
  if (!accept) {
    await db().from("trade_cycles").update({ status: "canceled" }).eq("id", cycleId);
    await db().from("approvals").update({ status: "superseded" }).eq("kind", "trade").eq("status", "pending").contains("payload", { cycle_id: cycleId });
    for (const u of parts) {
      await db().from("missions").update({ status: "SEARCHING" }).eq("user_id", u).eq("kind", "trade").eq("status", "AWAITING_APPROVAL");
      if (u !== userId) await notify({ userId: u, priority: "info", title: "Trade dissolved", body: "Another participant declined. Your agent keeps looking." });
    }
    return { status: "canceled" };
  }
  if ((legs ?? []).every((l) => l.giver_decision === "accepted")) {
    await db().from("trade_cycles").update({ status: "executing" }).eq("id", cycleId);
    // Cash adjustments are charged through the payment provider (sandbox by default).
    for (const l of legs ?? []) {
      if (l.cash_adjustment_cents > 0 && paymentProvider().id === "sandbox") await paymentProvider().charge({ amountCents: l.cash_adjustment_cents, transferGroup: `trade:${cycleId}`, currency: "USD", idempotencyKey: `trade:${l.id}`, paymentMethodRef: "sandbox", description: "Trade cash adjustment", metadata: { cycle_id: cycleId } });
      await db().from("inventory_items").update({ user_id: l.receiver_user_id, visibility: "private" }).eq("id", l.item_id);
    }
    await db().from("trade_cycles").update({ status: "completed" }).eq("id", cycleId);
    for (const u of parts) {
      await db().from("missions").update({ status: "COMPLETED", completed_at: new Date().toISOString() }).eq("user_id", u).eq("kind", "trade").eq("status", "AWAITING_APPROVAL");
      await notify({ userId: u, priority: "important", title: "Trade complete", body: "All parties accepted. Everyone now owns what they traded for.", link: "/inventory" });
      await logActivity({ userId: u, type: "trade.completed", title: "Multi-party trade completed", tone: "positive", refs: { cycle_id: cycleId } });
    }
    return { status: "completed" };
  }
  await db().from("trade_cycles").update({ status: "conditionally_committed" }).eq("id", cycleId);
  return { status: "waiting_for_others" };
}
