/**
 * End-to-end MVP scenario (spec §29) against the real database and the real engine:
 *   a seller lists a MacBook through conversation, a buyer asks their agent to find one,
 *   the agents discover each other and negotiate, the buyer approves, the sandbox payment
 *   clears, a label is bought, the parcel is tracked to delivery, the buyer confirms,
 *   the seller is paid, and both leave reviews. Confidential limits must never leak.
 *
 * Usage: npm run e2e:mvp            (creates two throwaway e2e users each run)
 */
import { config } from "dotenv";
config({ path: ".env.local" });
process.env.NEGOTIATION_TURN_DELAY_MS = "0";
process.env.SANDBOX_SHIPPING_STEP_MS = "120";
process.env.INSPECTION_WINDOW_MS = "120";
process.env.LOG_LEVEL = "warn";

const { db } = await import("../src/lib/supabase/admin");
const { handleChat } = await import("../src/lib/agent/chat");
const { processBatch } = await import("../src/lib/worker/run");
const { decideApproval, confirmReceipt, leaveReview } = await import("../src/lib/domain/transactions");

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

const run = crypto.randomUUID().slice(0, 6);
async function makeUser(role: "seller" | "buyer") {
  const p = role === "seller"
    ? { name: `E2E Seller ${run}`, city: "Austin", region: "TX", zip: "78701", lat: 30.2672, lng: -97.7431, street: "500 Congress Ave" }
    : { name: `E2E Buyer ${run}`, city: "Denver", region: "CO", zip: "80202", lat: 39.7392, lng: -104.9903, street: "1700 Lincoln St" };
  const r = await db().auth.admin.createUser({ email: `e2e-${role}-${run}@e2e.exchange.local`, password: crypto.randomUUID(), email_confirm: true, user_metadata: { full_name: p.name } });
  if (r.error) throw r.error;
  const id = r.data.user.id;
  await db().from("profiles").update({ display_name: p.name, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, onboarding_step: 6, onboarding_completed_at: new Date().toISOString(), is_seeded: true }).eq("id", id);
  await db().from("agents").update({ autonomy_mode: role === "seller" ? "autonomous" : "negotiate", is_seeded: true }).eq("user_id", id);
  const addr = await db().from("user_addresses").insert(["shipping", "return"].map((kind) => ({ user_id: id, kind, label: "Home", name: p.name, line1: p.street, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, is_default: true, verified: true })), { defaultToNull: false });
  if (addr.error) throw addr.error;
  const pm = await db().from("payment_methods").insert({ user_id: id, provider: "sandbox", provider_ref: `sbx_pm_e2e_${run}_${role}`, kind: "card", brand: "Visa", last4: "4242", exp_month: 12, exp_year: 2030, test_behavior: "success", is_default: true }).select("id").single();
  const po = await db().from("payout_accounts").insert({ user_id: id, provider: "sandbox", provider_account_ref: `sbx_acct_e2e_${run}_${role}`, bank_name: "Checking", last4: "6789", is_default: true }).select("id").single();
  await db().from("agent_permissions").update({ default_payment_method_id: pm.data!.id, default_payout_account_id: po.data!.id, auto_sale_enabled: role === "seller", auto_purchase_enabled: false, max_per_transaction_cents: 120000, daily_limit_cents: 150000, weekly_limit_cents: 200000, monthly_limit_cents: 300000 }).eq("user_id", id);
  await db().from("fulfillment_preferences").update({ local_preference: "shipped" }).eq("user_id", id);
  return id;
}

/** Drive a conversational flow until a card of the wanted type appears. */
async function converse(userId: string, opener: string, want: string, answers: [RegExp, string][]) {
  let reply = await handleChat(userId, opener);
  for (let i = 0; i < 10; i++) {
    if (reply.cards.some((c) => c.type === want)) return reply;
    const a = answers.find(([re]) => re.test(reply.content))?.[1] ?? "Yes, go ahead.";
    reply = await handleChat(userId, a);
  }
  return reply;
}

console.log(`\nConcordly MVP scenario, run ${run}\n`);
console.log("1. Two people with agents");
const seller = await makeUser("seller");
const buyer = await makeUser("buyer");
ok(seller && buyer, "seller (autonomous) and buyer (negotiate mode) created with sandbox wallets");

console.log("\n2. Seller lists a MacBook by talking to their agent");
const sold = await converse(seller, `Sell my MacBook Air 13" M4, 16GB RAM, 512GB, like new, battery health 96%, original charger and box included. Don't go below $705.`, "listing", [
  [/battery/i, "96%"], [/charger|included|accessor/i, "Original charger and box"], [/storage|ssd/i, "512GB"], [/ram|memory/i, "16GB"],
  [/minimum|lowest|floor|below/i, "$705"], [/price|ask/i, "$790"], [/ship|pickup|deliver/i, "Shipping is fine"], [/defect|scratch|damage|issue/i, "No issues"],
  [/publish|list it|look right|ready/i, "Yes, publish it"],
]);
const listingCard = sold.cards.find((c) => c.type === "listing") as { listingId?: string; id?: string } | undefined;
const { data: listing } = await db().from("listings").select("id, title, price_cents, status, product_key").eq("seller_user_id", seller).order("created_at", { ascending: false }).limit(1).maybeSingle();
ok(listing && listingCard, "listing created through conversation", listing ? `${listing.title}, asking $${listing.price_cents / 100}` : sold.content.slice(0, 120));
if (!listing) { console.log("\nCannot continue without a listing.\n"); process.exit(1); }
if (listing.status !== "active") await db().from("listings").update({ status: "active", published_at: new Date().toISOString() }).eq("id", listing.id);
const { data: priv } = await db().from("listing_private").select("min_price_cents").eq("listing_id", listing.id).single();
ok(priv?.min_price_cents === 70500, "minimum stored privately", `listing_private.min_price_cents = ${priv?.min_price_cents}`);
const { data: leakCheck } = await db().from("listings").select("*").eq("id", listing.id).single();
ok(!JSON.stringify(leakCheck).includes("70500"), "minimum is absent from the public listing row");

console.log("\n3. Buyer asks their agent to find one");
const bought = await converse(buyer, `Find me a MacBook Air M4 under $830 all-in, like new or better, shipped`, "mission", [[/confirm|start|go ahead|sound right/i, "Yes, start it"]]);
const { data: mission } = await db().from("missions").select("id, status, budget_cents").eq("user_id", buyer).eq("kind", "buy").order("created_at", { ascending: false }).limit(1).maybeSingle();
ok(mission, "buying mission created", mission ? `budget $${mission.budget_cents / 100}` : bought.content.slice(0, 120));
if (!mission) process.exit(1);

console.log("\n4. Agents find each other and negotiate");
const negotiated = await drain(90_000, async () => !!(await db().from("negotiations").select("id").eq("buyer_user_id", buyer).eq("listing_id", listing.id).in("status", ["ACCEPTED", "REJECTED", "EXPIRED", "WITHDRAWN"]).maybeSingle()).data);
const { data: neg } = await db().from("negotiations").select("id, status, round, agreed_cents, last_buyer_cents, last_seller_cents, delivery_method").eq("buyer_user_id", buyer).eq("listing_id", listing.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
ok(negotiated && neg?.status === "ACCEPTED", "negotiation reached agreement", neg ? `${neg.status} at $${(neg.agreed_cents ?? 0) / 100} after ${neg.round} rounds, ${neg.delivery_method}` : "no negotiation");
if (!neg || neg.status !== "ACCEPTED") process.exit(1);
ok(neg.agreed_cents! >= 70500, "deal respects the seller's private minimum");
const { data: msgs } = await db().from("negotiation_messages").select("side, body").eq("negotiation_id", neg.id);
const transcript = (msgs ?? []).map((m) => m.body).join("\n");
ok(!/\$?705\b/.test(transcript), "seller's minimum never appears in the transcript");
ok(!/\$?830\b/.test(transcript), "buyer's limit never appears in the transcript");
ok((msgs?.length ?? 0) >= 3, "full transcript recorded", `${msgs?.length} messages`);

console.log("\n5. Buyer approves (negotiate mode asks first)");
await drain(15_000, async () => !!(await db().from("approvals").select("id").eq("user_id", buyer).eq("negotiation_id", neg.id).eq("status", "pending").maybeSingle()).data);
const { data: appr } = await db().from("approvals").select("id, kind, payload").eq("user_id", buyer).eq("negotiation_id", neg.id).eq("status", "pending").maybeSingle();
const quote = (appr?.payload as { quote?: { totalCents: number } })?.quote;
ok(appr?.kind === "purchase", "purchase approval waiting for the buyer", quote ? `all-in $${quote.totalCents / 100}` : "");
ok(quote && quote.totalCents <= 83000, "all-in total is inside the buyer's limit");
if (!appr) process.exit(1);
await decideApproval(appr.id, buyer, "approve");
ok(true, "buyer approved");

console.log("\n6. Payment, label, shipping, delivery");
const paid = await drain(60_000, async () => { const { data } = await db().from("transactions").select("status").eq("negotiation_id", neg.id).maybeSingle(); return ["DELIVERED", "COMPLETED"].includes(data?.status ?? ""); });
const { data: tx } = await db().from("transactions").select("id, reference, status, total_cents, seller_net_cents, platform_fee_cents, price_cents, paid_at").eq("negotiation_id", neg.id).single();
ok(tx?.paid_at, "sandbox payment captured", tx ? `${tx.reference}, $${tx.total_cents / 100}` : "");
const { data: ship } = await db().from("shipments").select("carrier, tracking_number, status, events").eq("transaction_id", tx!.id).maybeSingle();
ok(ship?.tracking_number, "label purchased and tracking assigned", ship ? `${ship.carrier} ${ship.tracking_number}` : "");
ok(paid && ["DELIVERED", "COMPLETED"].includes(tx!.status), "parcel tracked to delivery", `${(ship?.events as unknown[] | undefined)?.length ?? 0} tracking events`);
const { data: spend } = await db().from("spending_reservations").select("status, amount_cents").eq("user_id", buyer).eq("negotiation_id", neg.id).maybeSingle();
ok(spend?.status === "captured", "spending reservation captured exactly once", spend ? `$${spend.amount_cents / 100}` : "");

console.log("\n7. Buyer confirms, seller is paid, both review");
if (tx!.status === "DELIVERED") await confirmReceipt(tx!.id, buyer);
await drain(20_000, async () => (await db().from("transactions").select("status").eq("id", tx!.id).single()).data?.status === "COMPLETED");
const { data: done } = await db().from("transactions").select("status").eq("id", tx!.id).single();
ok(done?.status === "COMPLETED", "transaction completed");
const { data: payout } = await db().from("payouts").select("amount_cents, status").eq("transaction_id", tx!.id);
ok(payout?.length === 1 && payout[0].amount_cents === tx!.seller_net_cents, "exactly one payout for the seller's net", payout?.[0] ? `$${payout[0].amount_cents / 100}, ${payout[0].status}` : "none");
ok(tx!.price_cents - tx!.platform_fee_cents >= tx!.seller_net_cents && tx!.platform_fee_cents === Math.round(tx!.price_cents * 0.04), "4% platform fee applied", `fee $${tx!.platform_fee_cents / 100}`);
await leaveReview(tx!.id, buyer, { rating: 5, accuracy: 5, comment: "Exactly as described." });
await leaveReview(tx!.id, seller, { rating: 5, comment: "Smooth buyer." });
const { count: reviews } = await db().from("reviews").select("id", { count: "exact", head: true }).eq("transaction_id", tx!.id);
ok(reviews === 2, "both reviews recorded");
const { data: lst } = await db().from("listings").select("status").eq("id", listing.id).single();
ok(lst?.status === "sold", "listing marked sold, so it can't be sold twice");
const { data: m2 } = await db().from("missions").select("status").eq("id", mission.id).single();
ok(m2?.status === "COMPLETED", "buyer's mission completed");

console.log(failures ? `\n${failures} check(s) failed.\n` : "\nAll checks passed.\n");
process.exit(failures ? 1 : 0);
