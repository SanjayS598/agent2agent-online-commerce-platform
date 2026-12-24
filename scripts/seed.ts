/** Reference data every install needs: categories, blocked terms and feature flags. Creates no people or listings, and is safe to run again. */
import { config } from "dotenv";
config({ path: ".env.local" });

const { db } = await import("../src/lib/supabase/admin");
const { CATEGORIES } = await import("../src/lib/catalog");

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
], { onConflict: "key", ignoreDuplicates: true }); // keeps switches an admin has changed

console.log("Categories, blocked terms and flags are in place.");
process.exit(0);
