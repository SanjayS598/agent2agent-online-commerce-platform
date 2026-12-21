/**
 * Development seed. Everything here is fictional and flagged `is_seeded`.
 * Negotiations and transactions are NOT inserted directly: the seed creates
 * listings and missions, then runs the real event-driven engine (matching →
 * negotiation → authorization → sandbox payment → sandbox shipping) to produce them.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
process.env.NEGOTIATION_TURN_DELAY_MS = "0";
process.env.SANDBOX_SHIPPING_STEP_MS = "150";
process.env.INSPECTION_WINDOW_MS = "150";
process.env.LOG_LEVEL = "warn";

const { db } = await import("../src/lib/supabase/admin");
const { CATEGORIES, CATALOG, CATALOG_BY_KEY, CONDITION_FACTOR, catalogImage, specQuestion } = await import("../src/lib/catalog");
const { createListing, createBuyMission } = await import("../src/lib/domain/missions");
const { processBatch } = await import("../src/lib/worker/run");
const { decideApproval } = await import("../src/lib/domain/transactions");

const DEMO_EMAIL = process.env.DEMO_EMAIL ?? "demo@exchange.local";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "exchange-demo-2026";

async function drain(label: string, maxMs = 120_000) {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < maxMs) {
    const n = await processBatch(20);
    if (n === 0) { idle++; if (idle > 4) break; await new Promise((r) => setTimeout(r, 250)); } else idle = 0;
  }
  const { count } = await db().from("event_queue").select("id", { count: "exact", head: true }).eq("status", "pending");
  console.log(`  ⤷ engine drained (${label}); ${count ?? 0} future events scheduled`);
}

// ── reference data ──────────────────────────────────────────────────────────
console.log("→ categories, policy, flags");
await db().from("categories").upsert(CATEGORIES.map((c, i) => ({ slug: c.slug, name: c.name, question_template: c.questions, sort: i })));
await db().from("categories").upsert([{ slug: "weapons", name: "Weapons", is_prohibited: true, sort: 99 }, { slug: "recalled", name: "Recalled products", is_prohibited: true, sort: 100 }]);
await db().from("prohibited_terms").upsert([
  { term: "firearm", reason: "Weapons are prohibited" }, { term: "ammunition", reason: "Weapons are prohibited" },
  { term: "counterfeit", reason: "Counterfeit goods are prohibited" }, { term: "replica designer", reason: "Counterfeit goods are prohibited" },
  { term: "prescription", reason: "Prescription drugs are prohibited" }, { term: "stolen", reason: "Stolen goods are prohibited" },
], { onConflict: "term" });
await db().from("feature_flags").upsert([
  { key: "multi_party_trading", enabled: true, description: "Trade-cycle discovery and conditional commitments" },
  { key: "liquidation", enabled: true, description: "Bulk selling missions with deadlines" },
  { key: "external_agents", enabled: true, description: "REST + MCP access for independently hosted agents" },
  { key: "chatgpt_subscription", enabled: false, description: "Subscription-backed inference (pending official program eligibility)" },
  { key: "live_payments", enabled: false, description: "Real money movement (requires compliance review)" },
]);

console.log("→ market observations (seed reference evidence)");
await db().from("market_observations").delete().eq("source", "seed_reference");
const obs = [];
const rand = (a: number, b: number) => a + Math.random() * (b - a);
for (const p of CATALOG) {
  const n = 3 + Math.floor(Math.random() * 10);
  for (let i = 0; i < n; i++) {
    const cond = (["like_new", "good", "good", "fair", "new"] as const)[Math.floor(Math.random() * 5)];
    const drift = 1 + (Math.random() - 0.5) * 0.16;
    const daysAgo = Math.floor(rand(2, 150));
    obs.push({ product_key: p.key, category: p.category, title: p.title, price_cents: Math.round((p.refCents * CONDITION_FACTOR[cond] * drift) / 500) * 500, condition: cond, source: "seed_reference", observed_at: new Date(Date.now() - daysAgo * 864e5 - (150 - daysAgo) * 0).toISOString() });
  }
}
await db().from("market_observations").insert(obs);

// ── people ─────────────────────────────────────────────────────────────────
interface Person { email: string; name: string; city: string; region: string; zip: string; lat: number; lng: number; street: string; autonomous?: boolean; demo?: boolean }
const PEOPLE: Person[] = [
  { email: DEMO_EMAIL, name: "Sanjay Shankar", city: "Brooklyn", region: "NY", zip: "11215", lat: 40.6681, lng: -73.9806, street: "418 7th Ave", demo: true },
  { email: "maya.chen@seed.exchange.local", name: "Maya Chen", city: "Brooklyn", region: "NY", zip: "11211", lat: 40.7128, lng: -73.9573, street: "88 N 6th St", autonomous: true },
  { email: "jordan.rivera@seed.exchange.local", name: "Jordan Rivera", city: "Jersey City", region: "NJ", zip: "07302", lat: 40.7196, lng: -74.0431, street: "250 Washington St", autonomous: true },
  { email: "priya.patel@seed.exchange.local", name: "Priya Patel", city: "Austin", region: "TX", zip: "78704", lat: 30.2457, lng: -97.7682, street: "1600 S Congress Ave", autonomous: true },
  { email: "alex.kim@seed.exchange.local", name: "Alex Kim", city: "Queens", region: "NY", zip: "11101", lat: 40.7447, lng: -73.9485, street: "27-10 Jackson Ave", autonomous: true },
  { email: "sam.okafor@seed.exchange.local", name: "Sam Okafor", city: "Chicago", region: "IL", zip: "60614", lat: 41.9214, lng: -87.6513, street: "2200 N Clark St", autonomous: true },
  { email: "leo.martins@seed.exchange.local", name: "Leo Martins", city: "Hoboken", region: "NJ", zip: "07030", lat: 40.7440, lng: -74.0324, street: "120 Washington St", autonomous: true },
  { email: "nina.duarte@seed.exchange.local", name: "Nina Duarte", city: "Oakland", region: "CA", zip: "94612", lat: 37.8044, lng: -122.2712, street: "1999 Harrison St", autonomous: true },
  { email: "theo.brooks@seed.exchange.local", name: "Theo Brooks", city: "Manhattan", region: "NY", zip: "10003", lat: 40.7316, lng: -73.9891, street: "55 E 10th St", autonomous: true },
  { email: "ava.nguyen@seed.exchange.local", name: "Ava Nguyen", city: "Seattle", region: "WA", zip: "98122", lat: 47.6145, lng: -122.3159, street: "1101 E Pike St", autonomous: true },
];

const { data: existingUsers } = await db().auth.admin.listUsers({ perPage: 1000 });
const ids: Record<string, string> = {};
console.log("→ users, agents, wallets, addresses");
for (const p of PEOPLE) {
  let u = existingUsers.users.find((x) => x.email === p.email);
  if (!u) {
    const r = await db().auth.admin.createUser({ email: p.email, password: p.demo ? DEMO_PASSWORD : crypto.randomUUID(), email_confirm: true, user_metadata: { full_name: p.name, seeded: true } });
    if (r.error) throw r.error;
    u = r.data.user;
  } else {
    // Idempotent re-run: never duplicate wallets; only backfill what is missing.
    ids[p.email] = u.id;
    const { count } = await db().from("user_addresses").select("id", { count: "exact", head: true }).eq("user_id", u.id);
    if (!count) { await addAddresses(u.id, p); console.log(`  backfilled addresses for ${p.name}`); }
    continue;
  }
  ids[p.email] = u!.id;
  const id = u!.id;
  await db().from("profiles").update({ display_name: p.name, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, onboarding_step: 6, onboarding_completed_at: new Date().toISOString(), is_seeded: true, role: p.demo ? "admin" : "user" }).eq("id", id);
  await db().from("agents").update({ autonomy_mode: p.autonomous ? "autonomous" : "negotiate", is_seeded: true, reputation_score: p.demo ? 4.9 : Number(rand(4.4, 5).toFixed(2)), completed_transactions: Math.floor(rand(3, 40)) }).eq("user_id", id);
  await addAddresses(id, p);
  await seedPersonRest(id, p);
}

async function addAddresses(id: string, p: Person) {
  const r = await db().from("user_addresses").insert([
    { user_id: id, kind: "shipping", label: "Home", name: p.name, line1: p.street, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, is_default: true, verified: true },
    { user_id: id, kind: "return", label: "Home", name: p.name, line1: p.street, city: p.city, region: p.region, postal_code: p.zip, lat: p.lat, lng: p.lng, is_default: true, verified: true },
    { user_id: id, kind: "pickup", label: p.demo ? "Grand Army Plaza entrance" : `${p.city} public library`, name: p.name, line1: p.demo ? "Grand Army Plaza" : "Main branch lobby", city: p.city, region: p.region, postal_code: p.zip, is_default: true, availability: { weekdays: "18:00-20:00", weekends: "10:00-16:00" } },
  ], { defaultToNull: false });
  if (r.error) throw new Error(`addresses: ${r.error.message}`);
}
async function seedPersonRest(id: string, p: Person) {
  const pm = await db().from("payment_methods").insert({ user_id: id, provider: "sandbox", provider_ref: `sbx_pm_${id.slice(0, 8)}`, kind: "card", brand: "Visa", last4: p.demo ? "4821" : String(Math.floor(rand(1000, 9999))), exp_month: 8, exp_year: 2029, test_behavior: "success", is_default: true, is_sandbox: true }).select("id").single();
  const po = await db().from("payout_accounts").insert({ user_id: id, provider: "sandbox", provider_account_ref: `sbx_acct_${id.slice(0, 8)}`, bank_name: "Checking", last4: p.demo ? "2910" : String(Math.floor(rand(1000, 9999))), status: "active", is_default: true, is_sandbox: true }).select("id").single();
  await db().from("agent_permissions").update({
    default_payment_method_id: pm.data!.id, default_payout_account_id: po.data!.id,
    auto_purchase_enabled: !!p.autonomous, auto_sale_enabled: !!p.autonomous,
    max_per_transaction_cents: p.autonomous ? 150000 : 20000, daily_limit_cents: p.autonomous ? 200000 : 30000,
    weekly_limit_cents: p.autonomous ? 300000 : 50000, monthly_limit_cents: p.autonomous ? 500000 : 50000, max_shipping_cents: 4000,
    auto_purchase_categories: p.demo ? ["audio", "gaming"] : [],
  }).eq("user_id", id);
  await db().from("fulfillment_preferences").update({ preferred_carriers: ["USPS", "UPS"], local_preference: "either", pickup_radius_miles: 20 }).eq("user_id", id);
}

const demo = ids[DEMO_EMAIL];
const demoAlreadySeeded = !!(await db().from("listings").select("id").eq("seller_user_id", demo).limit(1)).data?.length;
if (demoAlreadySeeded) {
  // Repair: fulfillment that stalled for lack of an address resumes now.
  const { data: stalled } = await db().from("shipments").select("transaction_id").eq("status", "pending").eq("method", "ship");
  const { startFulfillment } = await import("../src/lib/domain/transactions");
  for (const s of stalled ?? []) await startFulfillment(s.transaction_id);
  if (stalled?.length) await drain(`resumed ${stalled.length} stalled shipments`, 30_000);
  console.log("✓ already seeded");
  process.exit(0);
}

const prefs = (uid: string, agentKind: [string, string][]) => db().from("agents").select("id").eq("user_id", uid).single().then(({ data }) =>
  db().from("agent_preferences").insert(agentKind.map(([kind, value]) => ({ user_id: uid, agent_id: data!.id, kind, value, source: "declared" }))));
await prefs(demo, [["category", "laptops"], ["category", "gaming"], ["category", "furniture"], ["brand", "Apple"], ["brand", "Sony"], ["condition", "like_new"], ["negotiation", "Prefer fair, fast deals over squeezing every dollar"], ["delivery", "Local pickup within 20 miles when possible"], ["shipping", "USPS or UPS"]]);

// ── supply ─────────────────────────────────────────────────────────────────
const L = async (email: string, key: string, o: { price: number; min: number; condition?: "new" | "like_new" | "good" | "fair"; specs?: Record<string, string | number>; desc?: string; defects?: string[]; ships?: boolean; pickup?: boolean; auto?: boolean; title?: string; strategy?: "quick" | "balanced" | "max_price" }) => {
  const p = CATALOG_BY_KEY[key];
  const img = catalogImage(key);
  const { listing } = await createListing(ids[email], {
    title: o.title ?? p.title, category: p.category, brand: p.brand, productKey: p.key, specs: { ...p.specs, ...(o.specs ?? {}) },
    condition: o.condition ?? "good", defects: o.defects ?? [], disclosures: o.defects ?? [],
    description: o.desc ?? `${p.title} in ${(o.condition ?? "good").replace("_", " ")} condition. Well cared for, fully working, reset and ready for a new owner.`,
    tags: [p.brand.toLowerCase(), p.category, ...p.aliases.slice(0, 2)], priceCents: o.price * 100, minPriceCents: o.min * 100,
    ships: o.ships ?? true, localPickup: o.pickup ?? true, autoSell: o.auto ?? true, media: img ? [{ url: img }] : [], strategy: o.strategy ?? "balanced",
    faq: Object.entries({ ...p.specs, ...(o.specs ?? {}) }).map(([k, v]) => ({ q: specQuestion(k), a: String(v) })),
  });
  await db().from("listings").update({ is_seeded: true, published_at: new Date(Date.now() - rand(1, 96) * 3600e3).toISOString(), view_count: Math.floor(rand(12, 340)) }).eq("id", listing.id);
  return listing.id;
};

console.log("→ listings");
const M = "maya.chen@seed.exchange.local", J = "jordan.rivera@seed.exchange.local", P = "priya.patel@seed.exchange.local", A = "alex.kim@seed.exchange.local",
  S = "sam.okafor@seed.exchange.local", LM = "leo.martins@seed.exchange.local", N = "nina.duarte@seed.exchange.local", T = "theo.brooks@seed.exchange.local", AV = "ava.nguyen@seed.exchange.local";
// Demo user is selling a MacBook (the MVP scenario's seller side).
await L(DEMO_EMAIL, "macbook-air-m4-13", { price: 800, min: 700, condition: "like_new", specs: { ram_gb: 16, storage_gb: 512, battery_health: "96%", accessories: "Original charger and box" }, defects: ["Minor scratches on the bottom case"], desc: "2025 MacBook Air M4 with 16GB RAM and 512GB SSD. Lightly used, minor scratches on the bottom case only. Battery health 96%. Comes with the original charger and box." });
await L(M, "ps5-disc", { price: 350, min: 300, specs: { controllers: 2, accessories: "Two DualSense controllers" }, strategy: "balanced" });
await L(LM, "ps5-disc", { price: 365, min: 310, condition: "like_new", specs: { controllers: 1 } });
await L(T, "herman-miller-aeron", { price: 400, min: 340, specs: { size: "B", dimensions: "27 × 26 × 41 in" }, ships: false, desc: "Herman Miller Aeron, size B, fully loaded with lumbar support. Pickup in Manhattan — I can help carry it down." });
await L(A, "dell-s2721dgf", { price: 150, min: 120, specs: { size_in: 27, resolution: "2560×1440 165Hz", dead_pixels: "None" } });
await L(J, "macbook-air-m3-13", { price: 640, min: 570, specs: { ram_gb: 8, storage_gb: 256, battery_health: "91%" } });
await L(P, "macbook-pro-14-m4", { price: 1290, min: 1150, condition: "like_new", specs: { ram_gb: 16, storage_gb: 512 } });
await L(S, "switch-oled", { price: 235, min: 195, specs: { accessories: "Dock, Joy-Cons, case" } });
await L(N, "steam-deck-oled", { price: 430, min: 380, condition: "like_new" });
await L(AV, "sony-wh1000xm5", { price: 220, min: 175 });
await L(M, "standing-desk", { price: 260, min: 200, ships: false, specs: { dimensions: "60 × 30 in top" } });
await L(J, "iphone-16-pro", { price: 690, min: 620, specs: { storage_gb: 256, carrier: "Unlocked", battery_health: "94%" } });
await L(P, "ipad-air-m2", { price: 430, min: 370, specs: { storage_gb: 128 } });
await L(A, "fujifilm-x100vi", { price: 1550, min: 1420, condition: "like_new", specs: { shutter_count: "2,100" } });
await L(LM, "west-elm-sofa", { price: 850, min: 650, ships: false, condition: "good", defects: ["Small pilling on left cushion"] });
await L(T, "breville-barista", { price: 360, min: 290 });
await L(S, "xbox-series-x", { price: 320, min: 270 });
await L(N, "macbook-air-m2-13", { price: 520, min: 460, specs: { ram_gb: 8, storage_gb: 256 } });
await L(AV, "lg-27gp850", { price: 210, min: 170 });
await L(M, "specialized-allez", { price: 700, min: 600, ships: false });
await L(J, "dining-table", { price: 280, min: 200, ships: false });
await L(P, "iphone-15", { price: 390, min: 340, specs: { storage_gb: 128, carrier: "Unlocked" } });
await L(T, "sony-a7iv", { price: 1600, min: 1480 });
await L(A, "steelcase-leap-v2", { price: 360, min: 300, ships: false });
await L(S, "samsung-odyssey-g7", { price: 330, min: 280 });
await L(LM, "trek-fx3", { price: 620, min: 520, ships: false });
await L(N, "ipad-pro-m4", { price: 790, min: 700 });
await L(AV, "apple-studio-display", { price: 1080, min: 950 });

console.log("→ demo inventory (private + discoverable)");
const inv = async (key: string, o: { visibility: "private" | "discoverable"; condition?: "good" | "like_new"; attractive?: number; paid?: number }) => {
  const p = CATALOG_BY_KEY[key];
  const it = await db().from("inventory_items").insert({ user_id: demo, title: p.title, brand: p.brand, product_key: p.key, category: p.category, specs: p.specs, condition: o.condition ?? "good", visibility: o.visibility, attractive_offer_cents: o.attractive ? o.attractive * 100 : null, purchase_price_cents: o.paid ? o.paid * 100 : null, purchased_at: "2024-10-02", estimated_value_cents: Math.round(p.refCents * CONDITION_FACTOR[o.condition ?? "good"]), estimate_confidence: "medium", is_seeded: true }).select("id").single();
  const img = catalogImage(key);
  if (img) await db().from("inventory_media").insert({ item_id: it.data!.id, user_id: demo, url: img });
  return it.data!.id;
};
await inv("iphone-15", { visibility: "private", paid: 799 });
await inv("lg-27gp850", { visibility: "discoverable", attractive: 240, paid: 449 });
await inv("sony-wh1000xm5", { visibility: "private", condition: "like_new", paid: 399 });
await inv("switch-oled", { visibility: "discoverable", attractive: 260, paid: 349 });
await inv("kitchenaid-mixer", { visibility: "private", paid: 449 });
await inv("ikea-kallax", { visibility: "private", paid: 150 });

await drain("listings matched");

// ── demand ─────────────────────────────────────────────────────────────────
console.log("→ buying missions (other agents)");
const buy = (email: string, key: string, max: number, extra: Partial<Parameters<typeof createBuyMission>[1]> = {}) =>
  createBuyMission(ids[email], { title: CATALOG_BY_KEY[key].title, query: CATALOG_BY_KEY[key].title, productKey: key, maxTotalCents: max * 100, ...extra });
// These complete end-to-end (both sides autonomous) → real completed transactions for history.
await buy(J, "dell-s2721dgf", 190);
await buy(AV, "switch-oled", 270);
await buy(LM, "sony-wh1000xm5", 230);
await buy(S, "iphone-15", 430);
await drain("autonomous deals", 180_000);
// The MVP scenario's buyer side: another agent wants a MacBook under $800 → negotiates with the demo user's listing.
await buy(A, "macbook-air-m4-13", 800, { requiredSpecs: { ram_gb: 16 } });
// Open demand (aggregated in the Demand view) with no supply yet.
for (const [e, k, m] of [[P, "lg-27gp850", 260], [S, "dell-s2721dgf", 200], [T, "dell-s2721dgf", 210], [N, "lg-27gp850", 250], [M, "switch-2", 420], [J, "switch-2", 430], [AV, "kitchenaid-mixer", 260], [LM, "ikea-kallax", 90], [P, "iphone-17", 760], [T, "iphone-17", 780]] as const) await buy(e, k, m);

console.log("→ demo buying missions");
await createBuyMission(demo, { title: "PlayStation 5", query: "PlayStation 5 disc console", productKey: "ps5-disc", maxTotalCents: 40000, targetCents: 32000, autonomy: "negotiate" });
await createBuyMission(demo, { title: "Office chair within 20 miles", query: "ergonomic office chair aeron leap", category: "furniture", productKey: null, maxTotalCents: 45000, delivery: "pickup", radiusMiles: 20 });
await drain("demand + negotiations", 180_000);

// One deal the demo user sold earlier, approved by them (history).
const { data: pendingDemo } = await db().from("approvals").select("id, kind").eq("user_id", demo).eq("status", "pending").eq("kind", "sale");
for (const a of pendingDemo ?? []) await decideApproval(a.id, demo, "approve");
await drain("post-approval", 60_000);

const counts = await Promise.all(["listings", "negotiations", "transactions", "missions", "approvals", "agent_events"].map(async (t) => `${t}=${(await db().from(t).select("id", { count: "exact", head: true })).count}`));
console.log("✓ seed complete:", counts.join(" "));
console.log(`  Demo login: ${DEMO_EMAIL} / ${DEMO_PASSWORD} (admin)`);
process.exit(0);
