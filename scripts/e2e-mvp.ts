/**
 * End-to-end scenario against the real database and engine, with sandbox money and shipping: people write their own
 * listings, one buyer's agent negotiates with two sellers and commits to the better one, payment is charged once,
 * the payout waits for inspection, and a return after payout unwinds every cent. Limits must never leak.
 *
 * Usage: npm run e2e:mvp            (creates three throwaway people each run, then locks them)
 */
import { config } from "dotenv";
config({ path: ".env.local" });
process.env.NEGOTIATION_TURN_DELAY_MS = "0";
process.env.SANDBOX_SHIPPING_STEP_MS = "120";
process.env.INSPECTION_WINDOW_MS = "120";
process.env.COMPARE_WINDOW_MS = "40000"; // about one full talk at real AI speed, as in production; it ends early once nobody is still talking
process.env.PLATFORM_FEE_BPS = "700";
process.env.PRO_TRIAL_DAYS = "0"; // so sellers pay the Free fee
process.env.LOG_LEVEL = "warn";

const { db } = await import("../src/lib/supabase/admin");
const { handleChat } = await import("../src/lib/agent/chat");
const { processBatch } = await import("../src/lib/worker/run");
const { sellerNet } = await import("../src/lib/domain/fees");
const { createListing, createBuyMission } = await import("../src/lib/domain/missions");
const { manualMove } = await import("../src/lib/domain/negotiation/engine");
const { emergencyStop } = await import("../src/lib/domain/account");
const { approveReturn, cancelTransaction, confirmReceipt, decideApproval, leaveReview, processPayment, processPayout, refundReturn, requestReturn } = await import("../src/lib/domain/transactions");

let failures = 0;
const ok = (cond: unknown, label: string, detail = "") => { console.log(`${cond ? "  ✓" : "  ✗"} ${label}${detail ? `  (${detail})` : ""}`); if (!cond) failures++; return !!cond; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function drain(maxMs = 60_000, until?: () => Promise<boolean>) {
  const t0 = Date.now(); let idle = 0;
  while (Date.now() - t0 < maxMs) {
    if (until && (await until())) return true;
    const n = await processBatch(25);
    if (n === 0) { idle++; if (!until && idle > 6) return true; await sleep(200); } else idle = 0;
  }
  return until ? until() : true;
}

const FEE = { bps: 700, overBps: 350, tierCents: 5000 };
const run = crypto.randomUUID().slice(0, 6);
async function makeUser(role: "seller" | "buyer") {
  const p = role === "seller"
    ? { name: `E2E Seller ${run}`, city: "Austin", region: "TX", zip: "78701", lat: 30.2672, lng: -97.7431, street: "500 Congress Ave" }
    : { name: `E2E Buyer ${run}`, city: "Denver", region: "CO", zip: "80202", lat: 39.7392, lng: -104.9903, street: "1700 Lincoln St" };
  const r = await db().auth.admin.createUser({ email: `e2e-${role}-${run}-${crypto.randomUUID().slice(0, 4)}@e2e.exchange.local`, password: crypto.randomUUID(), email_confirm: true, user_metadata: { full_name: p.name } });
  if (r.error) throw r.error;
  const id = r.data.user.id;
  await db().from("profiles").update({ display_name: p.name, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, onboarding_step: 6, onboarding_completed_at: new Date().toISOString(), is_seeded: true }).eq("id", id);
  await db().from("agents").update({ autonomy_mode: role === "seller" ? "autonomous" : "negotiate", is_seeded: true }).eq("user_id", id);
  const addr = await db().from("user_addresses").insert(["shipping", "return"].map((kind) => ({ user_id: id, kind, label: "Home", name: p.name, line1: p.street, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, is_default: true, verified: true })), { defaultToNull: false });
  if (addr.error) throw addr.error;
  const pm = await db().from("payment_methods").insert({ user_id: id, provider: "sandbox", provider_ref: `sbx_pm_e2e_${id.slice(0, 8)}`, kind: "card", brand: "Visa", last4: "4242", exp_month: 12, exp_year: 2030, test_behavior: "success", is_default: true }).select("id").single();
  const po = await db().from("payout_accounts").insert({ user_id: id, provider: "sandbox", provider_account_ref: `sbx_acct_e2e_${id.slice(0, 8)}`, bank_name: "Checking", last4: "6789", is_default: true }).select("id").single();
  await db().from("agent_permissions").update({ default_payment_method_id: pm.data!.id, default_payout_account_id: po.data!.id, auto_sale_enabled: role === "seller", auto_purchase_enabled: false, max_per_transaction_cents: 120000, daily_limit_cents: 150000, weekly_limit_cents: 200000, monthly_limit_cents: 300000 }).eq("user_id", id);
  await db().from("fulfillment_preferences").update({ local_preference: "shipped" }).eq("user_id", id);
  return id;
}

console.log(`\nAmidly MVP scenario, run ${run}\n`);
const ITEM = `Kestrel ${run} field recorder`;
const list = (userId: string, o: { price: number; minNet: number; condition: "like_new" | "fair"; auto?: boolean }) => createListing(userId, {
  title: ITEM, description: "Four-track recorder, tested and working.", category: "audio", specs: { tracks: 4 }, condition: o.condition, priceCents: o.price, minNetCents: o.minNet,
  ships: true, localPickup: false, autoSell: o.auto ?? true, strategy: "balanced", publish: true,
});
const rejects = async (p: Promise<unknown>) => p.then(() => null, (e: Error & { code?: string }) => e.code ?? e.message);

console.log("1. Two sellers and a buyer");
const seller = await makeUser("seller"), rival = await makeUser("seller"), buyer = await makeUser("buyer");
ok(seller && rival && buyer, "three people with agents and sandbox wallets");

console.log("\n2. Sellers write their own listings");
const chat = await handleChat(seller, `Sell my ${ITEM} for at least $300`);
const { count: afterChat } = await db().from("listings").select("id", { count: "exact", head: true }).eq("seller_user_id", seller);
ok(chat.cards.some((c) => c.type === "link" && c.href.startsWith("/listings/new")) && afterChat === 0, "asking the agent to sell opens the form and publishes nothing");
ok((await rejects(list(seller, { price: 30000, minNet: 29000, condition: "like_new" }))) === "min_above_price", "a minimum payout the asking price can't reach is refused");
const { listing } = await list(seller, { price: 40000, minNet: 32000, condition: "like_new" });
const { data: priv } = await db().from("listing_private").select("min_price_cents, min_net_cents").eq("listing_id", listing.id).single();
ok(priv?.min_net_cents === 32000 && sellerNet(priv.min_price_cents, FEE) >= 32000 && sellerNet(priv.min_price_cents - 1, FEE) < 32000, "minimum payout converts to the right price floor", `$320 net needs $${(priv?.min_price_cents ?? 0) / 100}`);
ok((await rejects(list(seller, { price: 40000, minNet: 32000, condition: "like_new" }))) === "possible_duplicate", "listing the same thing twice asks first");
const other = (await list(rival, { price: 40000, minNet: 32000, condition: "fair" })).listing;
const { data: row } = await db().from("listings").select("*").eq("id", listing.id).single();
ok(!JSON.stringify(row).includes("32000") && !JSON.stringify(row).includes(String(priv?.min_price_cents)), "neither minimum is on the public listing row");

console.log("\n3. One buyer, two sellers at once");
const { mission } = await createBuyMission(buyer, { title: ITEM, query: ITEM, category: "audio", maxTotalCents: 43000, minCondition: "fair", delivery: "ship", strategy: "balanced" });
const settled = await drain(90_000, async () => !!(await db().from("transactions").select("id").eq("buyer_user_id", buyer).maybeSingle()).data);
const { data: negs } = await db().from("negotiations").select("id, listing_id, status, agreed_cents, round").eq("buyer_user_id", buyer);
const win = negs?.find((n) => n.status === "ACCEPTED");
ok(settled && win, "the agent reached one agreement", win ? `$${win.agreed_cents! / 100} after ${win.round} rounds` : JSON.stringify(negs));
if (!win) process.exit(1);
ok(negs!.length === 2 && negs!.filter((n) => n.status === "ACCEPTED").length === 1, "it negotiated with both sellers and committed to one", negs!.map((n) => n.status).join(", "));
ok(win.listing_id === listing.id, "it chose the better-condition item at a comparable price");
const winner = win.listing_id === listing.id ? seller : rival;
ok(sellerNet(win.agreed_cents!, FEE) >= 32000, "the deal leaves the seller their minimum");
const { data: msgs } = await db().from("negotiation_messages").select("body").in("negotiation_id", negs!.map((n) => n.id));
const transcript = (msgs ?? []).map((m) => m.body).join("\n");
ok(!/\$?320\b/.test(transcript) && !/\$?430\b/.test(transcript), "neither side's limit appears in any message", `${msgs?.length} messages`);

console.log("\n4. Approval, payment, delivery");
await drain(15_000, async () => !!(await db().from("approvals").select("id").eq("user_id", buyer).eq("status", "pending").eq("kind", "purchase").maybeSingle()).data);
const { data: appr } = await db().from("approvals").select("id, payload").eq("user_id", buyer).eq("kind", "purchase").eq("status", "pending").maybeSingle();
const quote = (appr?.payload as { quote?: { totalCents: number } })?.quote;
ok(quote && quote.totalCents <= 43000, "purchase waits for the buyer, inside their all-in limit", quote ? `$${quote.totalCents / 100}` : "");
if (!appr) process.exit(1);
await decideApproval(appr.id, buyer, "approve");
const txId = (await db().from("transactions").select("id").eq("buyer_user_id", buyer).single()).data!.id as string;
// Two workers picking up the same payment must still charge once.
await Promise.all([processPayment(txId), processPayment(txId)]);
const delivered = await drain(60_000, async () => ["DELIVERED", "COMPLETED"].includes((await db().from("transactions").select("status").eq("id", txId).single()).data?.status ?? ""));
const tx = (await db().from("transactions").select("*").eq("id", txId).single()).data!;
const { data: pays } = await db().from("payments").select("id, status, idempotency_key").eq("transaction_id", txId);
ok(pays?.length === 1 && pays[0].status === "succeeded", "charged exactly once under concurrent processing", pays?.[0]?.idempotency_key);
ok(tx.platform_fee_cents === 350 + Math.round((tx.price_cents - 5000) * 0.035), "7% of the first $50, then 3.5%", `$${tx.platform_fee_cents / 100} on $${tx.price_cents / 100}`);
ok(tx.seller_net_cents >= 32000, "seller's proceeds meet their minimum", `$${tx.seller_net_cents / 100}`);
ok(delivered, "label bought and parcel tracked to delivery");
ok(!(await cancelTransaction(txId, "late cancel").catch(() => false)), "a paid order can't be canceled");

console.log("\n5. Inspection, delayed payout, ownership");
if ((await db().from("transactions").select("status").eq("id", txId).single()).data?.status === "DELIVERED") await confirmReceipt(txId, buyer);
await drain(20_000, async () => (await db().from("payouts").select("status").eq("transaction_id", txId).maybeSingle()).data?.status === "paid");
await Promise.all([processPayout(txId), processPayout(txId)]);
const { data: payout } = await db().from("payouts").select("amount_cents, status").eq("transaction_id", txId);
ok(payout?.length === 1 && payout[0].status === "paid" && payout[0].amount_cents === tx.seller_net_cents, "one payout, for exactly the net proceeds");
ok((await db().from("inventory_items").select("id").eq("source_transaction_id", txId)).data?.length === 1, "the purchase joined the buyer's inventory");
ok((await db().from("missions").select("status").eq("id", mission.id).single()).data?.status === "COMPLETED", "the buyer's mission completed");
ok((await db().from("listings").select("status").eq("id", win.listing_id).single()).data?.status === "sold", "the item is sold and can't be sold again");
const loser = win.listing_id === listing.id ? other.id : listing.id;
ok((await db().from("listings").select("status").eq("id", loser).single()).data?.status === "active", "the other seller's item is still for sale");
await leaveReview(txId, buyer, { rating: 5, accuracy: 5, comment: "Exactly as described." });
await leaveReview(txId, winner, { rating: 5, comment: "Smooth buyer." });
ok((await db().from("reviews").select("id", { count: "exact", head: true }).eq("transaction_id", txId)).count === 2, "both sides reviewed");

console.log("\n6. A return after payout takes the money back");
const ret = await requestReturn(txId, buyer, "Not as described", "One channel is noisy.");
const { data: r } = await db().from("returns").select("id").eq("transaction_id", txId).maybeSingle();
if (ok(ret.ok && r, "return opened inside the window")) {
  await approveReturn(r!.id, winner);
  await refundReturn(r!.id, winner);
  await refundReturn(r!.id, winner).catch(() => null);
  const { data: led } = await db().from("ledger_entries").select("kind, amount_cents").eq("transaction_id", txId);
  const sum = (k: string) => (led ?? []).filter((x) => x.kind === k).reduce((s, x) => s + Number(x.amount_cents), 0);
  ok(sum("charge") === tx.total_cents && sum("charge") + sum("refund") === 0, "buyer refunded in full, once");
  ok(sum("payout") + sum("payout_reversal") === 0 && sum("payout") === -tx.seller_net_cents, "seller's payout reversed, once");
  ok((await db().rpc("outstanding_commitments", { p_user: buyer })).data === 0, "the buyer's spending allowance is back");
}

console.log("\n7. Taking over by hand");
const { mission: m2 } = await createBuyMission(buyer, { title: ITEM, query: ITEM, category: "audio", maxTotalCents: 41000, minCondition: "fair", delivery: "ship" });
await drain(20_000, async () => !!(await db().from("negotiations").select("id").eq("buyer_mission_id", m2.id).maybeSingle()).data);
const n2 = (await db().from("negotiations").select("id").eq("buyer_mission_id", m2.id).maybeSingle()).data;
if (ok(n2, "a second mission opened a negotiation")) {
  await db().from("negotiations").update({ turn: "buyer", status: "ACTIVE", buyer_manual: true }).eq("id", n2!.id).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING"]);
  ok(/budget/.test((await rejects(manualMove(n2!.id, buyer, { move: "offer", priceCents: 60000 }))) ?? ""), "a manual offer can't go past the buyer's own budget");
}

console.log("\n8. Emergency stop");
await db().from("external_agent_credentials").insert({ user_id: buyer, agent_id: (await db().from("agents").select("id").eq("user_id", buyer).single()).data!.id, name: "e2e", key_prefix: "exk_e2e", key_hash: crypto.randomUUID(), scopes: ["read"] });
const stop = await emergencyStop(buyer);
ok(stop.pausedMissions >= 1 && stop.revokedKeys === 1, "missions paused and external keys revoked");

// These people are throwaways: take their listings down and lock them.
for (const u of [seller, rival, buyer]) {
  await emergencyStop(u).catch(() => {});
  await db().from("listings").update({ status: "withdrawn" }).eq("seller_user_id", u).eq("status", "active");
  await db().from("buying_intents").update({ status: "canceled" }).eq("user_id", u).eq("status", "active");
  await db().from("profiles").update({ suspended_at: new Date().toISOString() }).eq("id", u);
  await db().auth.admin.updateUserById(u, { ban_duration: "876000h" });
}
console.log(failures ? `\n${failures} check(s) failed.\n` : "\nAll checks passed.\n");
process.exit(failures ? 1 : 0);
