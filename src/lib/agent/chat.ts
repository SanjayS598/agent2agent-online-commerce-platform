import "server-only";
import { z } from "zod";
import { db, must } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, CATEGORY_BY_SLUG, CONDITION_LABEL, detectCondition, detectDefects, extractSpecs, guessCategory, identifyProduct, type Condition, type SpecQuestion, specQuestion } from "@/lib/catalog";
import { usd, roundStep } from "@/lib/money";
import { interpret, interpretRules, parseDate, type Command } from "@/lib/ai/interpret";
import { structured, aiAvailable, INJECTION_GUARD } from "@/lib/ai/gateway";
import { estimateValue } from "@/lib/domain/pricing";
import { createBuyMission, createListing, createLiquidationMission, createUpgradeMission, agentFor } from "@/lib/domain/missions";
import { createTradeMission } from "@/lib/domain/trading";
import { logActivity } from "@/lib/domain/activity";
import { LIVE_MISSION, OPEN_NEGOTIATION, STATUS_LABEL } from "@/lib/domain/states";
import { recordSignal } from "@/lib/recs/engine";

export type Card =
  | { type: "listing"; listingId: string; title: string; priceCents: number; condition: string; image?: string | null; note: string }
  | { type: "mission"; missionId: string; title: string; kind: string; budgetCents?: number | null; note: string }
  | { type: "estimate"; title: string; cents: number | null; lowCents: number | null; highCents: number | null; confidence: string; sampleSize: number }
  | { type: "upgrade"; sellTitle: string; sellCents: number | null; buyTitle: string; buyCents: number | null; maxNetCents: number; missionId: string }
  | { type: "suggestions"; items: string[] }
  | { type: "status"; rows: { label: string; value: string; href?: string }[] };

interface SellDraft {
  title?: string; brand?: string | null; productKey?: string | null; category?: string; specs: Record<string, string | number>;
  condition?: Condition; defects: string[]; notes: string[]; media: { storagePath: string }[]; asked: string[]; unknown: string[];
  priceCents?: number; estimate?: { cents: number | null; confidence: string };
}
type ChatState = { flow: "sell"; stage: "identify" | "details" | "price" | "minimum"; draft: SellDraft } | { flow: "buy"; stage: "budget" | "product"; cmd: Command } | null;

export interface Reply { content: string; cards: Card[]; state: ChatState }

const SELL_STATE = (draft: SellDraft, stage: "identify" | "details" | "price" | "minimum"): ChatState => ({ flow: "sell", stage, draft });

// ──────────────────────────────────────────────────────────────────────────

export async function handleChat(userId: string, text: string, attachments: { storagePath: string; mediaType: string }[] = [], thread = "main"): Promise<Reply & { id: string }> {
  const clean = text.slice(0, 2000);
  must(await db().from("chat_messages").insert({ user_id: userId, thread, role: "user", content: clean, attachments }), "chat in");
  const last = (await db().from("chat_messages").select("state").eq("user_id", userId).eq("thread", thread).eq("role", "agent").order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  const state = (last?.state ?? null) as ChatState;
  let reply: Reply;
  try {
    reply = await route(userId, clean, attachments, state);
  } catch (e) {
    const msg = (e as Error).message;
    reply = { content: `I couldn't do that: ${msg}`, cards: [], state: null };
  }
  const row = must(await db().from("chat_messages").insert({ user_id: userId, thread, role: "agent", content: reply.content, cards: reply.cards, state: reply.state }).select("id").single(), "chat out");
  return { ...reply, id: row.id };
}

async function route(userId: string, text: string, attachments: { storagePath: string; mediaType: string }[], state: ChatState): Promise<Reply> {
  const t = text.toLowerCase().trim();
  if (/^(cancel|never ?mind|stop that|start over)\b/.test(t) && state) return { content: "No problem — I've dropped that. What else can I do?", cards: [], state: null };
  if (state?.flow === "sell") return continueSell(userId, text, attachments, state.draft, state.stage);
  if (state?.flow === "buy") return continueBuy(userId, text, state.cmd, state.stage);
  if (attachments.length && !/\b(find|buy|looking for)\b/.test(t)) return startSell(userId, text, attachments);

  const cmd = await interpret(text, userId);
  switch (cmd.intent) {
    case "sell": return startSell(userId, text, attachments, cmd);
    case "buy": void recordSignal(userId, "search", { productKey: cmd.product_key ?? null, category: cmd.category ?? null, query: cmd.product ?? text }); return startBuy(userId, cmd);
    case "upgrade": return startUpgrade(userId, cmd);
    case "trade": return startTrade(userId, cmd);
    case "liquidate": return startLiquidation(userId, cmd, text);
    case "pause_purchasing": return pausePurchasing(userId, cmd);
    case "resume": return resumeAgent(userId);
    case "set_autonomy": return { content: `Changing autonomy affects what I can do with your money, so please confirm it in Settings → Agent. I've opened the way for you.`, cards: [{ type: "suggestions", items: ["Show my agent settings"] }], state: null };
    case "status": return status(userId);
    case "valuation": return valuation(userId, cmd);
    default: return help();
  }
}

/** "What is my stuff worth?": estimates from completed sales, with confidence, plus live demand. */
async function valuation(userId: string, cmd: Command): Promise<Reply> {
  if (cmd.product_key) {
    const p = CATALOG_BY_KEY[cmd.product_key];
    const est = await estimateValue(p.key, cmd.min_condition ?? "good");
    const { count } = await db().from("buying_intents").select("id", { count: "exact", head: true }).eq("product_key", p.key).eq("status", "active").neq("user_id", userId);
    return {
      content: est.cents ? `A ${p.title} in ${CONDITION_LABEL[(cmd.min_condition ?? "good") as Condition].toLowerCase()} condition sells for about **${usd(est.cents)}** right now.${count ? ` ${count} buyer${count > 1 ? "s are" : " is"} looking for one.` : ""}` : `I don't have enough recent sales of the ${p.title} to price it confidently yet.`,
      cards: [{ type: "estimate", title: p.title, cents: est.cents, lowCents: est.lowCents, highCents: est.highCents, confidence: est.confidence, sampleSize: est.sampleSize }, { type: "suggestions", items: [`Sell my ${p.title}`, "What is my stuff worth?"] }],
      state: null,
    };
  }
  const { data: items } = await db().from("inventory_items").select("id, title, product_key, condition, estimated_value_cents, visibility").eq("user_id", userId).is("archived_at", null).order("estimated_value_cents", { ascending: false, nullsFirst: false }).limit(25);
  if (!items?.length) return { content: "You haven't added anything yet. Tell me what you own, like \"what's my iPhone 15 Pro worth?\", or snap a photo and I'll price it.", cards: [{ type: "suggestions", items: ["What's my MacBook Air M2 worth?", "Sell something"] }], state: null };
  const fresh = await Promise.all(items.map(async (i) => i.product_key ? { ...i, est: await estimateValue(i.product_key, i.condition as Condition) } : { ...i, est: null }));
  const keys = fresh.map((i) => i.product_key).filter(Boolean) as string[];
  const { data: demand } = keys.length ? await db().from("buying_intents").select("product_key").in("product_key", keys).eq("status", "active").neq("user_id", userId) : { data: [] };
  const want = new Map<string, number>(); for (const d of demand ?? []) want.set(d.product_key!, (want.get(d.product_key!) ?? 0) + 1);
  const value = (i: (typeof fresh)[number]) => i.est?.cents ?? i.estimated_value_cents ?? 0;
  const total = fresh.reduce((s, i) => s + value(i), 0);
  const hot = fresh.filter((i) => i.product_key && want.get(i.product_key) && i.visibility !== "listed");
  const rows = fresh.slice(0, 8).map((i) => ({ label: i.title, value: `${value(i) ? usd(value(i)) : "Not enough data"}${i.est?.confidence && i.est.confidence !== "none" ? `, ${i.est.confidence} confidence` : ""}${i.product_key && want.get(i.product_key) ? `, ${want.get(i.product_key)} looking` : ""}`, href: "/inventory" }));
  return {
    content: `Your ${fresh.length} item${fresh.length > 1 ? "s are" : " is"} worth about **${usd(total)}** at today's prices.${hot.length ? ` Buyers are actively looking for your ${hot.slice(0, 2).map((h) => h.title).join(" and ")}.` : ""}`,
    cards: [{ type: "status", rows }, { type: "suggestions", items: hot.length ? [`Sell my ${hot[0].title}`, "Clear out everything by next month"] : ["Clear out everything by next month", "What are you working on?"] }],
    state: null,
  };
}

function help(): Reply {
  return {
    content: "Tell me an outcome and I'll handle the rest. I can buy, sell, upgrade, trade, or clear out a whole apartment — negotiating with other agents within the limits you've set.",
    cards: [{ type: "suggestions", items: ["Find me a MacBook Air M4 under $800", "Sell my old gaming PC for at least $600", "Upgrade my iPhone for less than $200 out of pocket", "What are you working on?"] }],
    state: null,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Selling: conversational listing creation
// ──────────────────────────────────────────────────────────────────────────

const VisionId = z.object({
  title: z.string(), brand: z.string().nullable(), category: z.string(), catalog_key: z.string().nullable(),
  visible_condition: z.enum(["new", "like_new", "good", "fair", "poor"]).nullable(),
  visible_defects: z.array(z.string()), visible_specs: z.record(z.string(), z.union([z.string(), z.number()])),
  certainty: z.enum(["high", "medium", "low"]),
});

async function identifyFromPhotos(userId: string, attachments: { storagePath: string; mediaType: string }[]) {
  if (!attachments.length || !(await aiAvailable(userId))) return null;
  const parts = [];
  for (const a of attachments.slice(0, 3)) {
    const { data } = await db().storage.from("media").download(a.storagePath);
    if (!data) continue;
    parts.push({ type: "image" as const, mediaType: a.mediaType, data: Buffer.from(await data.arrayBuffer()).toString("base64") });
  }
  if (!parts.length) return null;
  const r = await structured({
    purpose: "identify.product", tier: "complex", schema: VisionId, maxTokens: 1500,
    system: `Identify the product in these photos for a resale listing. Only report what is visible; never guess hidden specs like RAM or storage. Categories: ${Object.keys(CATEGORY_BY_SLUG).join(", ")}. Catalog keys: ${Object.keys(CATALOG_BY_KEY).join(", ")}.`,
    content: [...parts, { type: "text", text: "What is this item? Note any visible wear or damage." }],
  }, { userId });
  return r.ok ? r.data : null;
}

function nextQuestions(d: SellDraft): SpecQuestion[] {
  const cat = CATEGORY_BY_SLUG[d.category ?? "other"] ?? CATEGORY_BY_SLUG.other;
  return cat.questions.filter((q) => q.required && d.specs[q.key] === undefined && !d.unknown.includes(q.key) && !(q.key === "issues" && (d.condition || d.defects.length)) && !(q.key === "model_year" && d.productKey));
}

function applyAnswer(d: SellDraft, text: string) {
  const id = identifyProduct(text);
  if (id && !d.productKey) { d.productKey = id.product.key; d.title = id.product.title; d.brand = id.product.brand; d.category = id.product.category; }
  Object.assign(d.specs, extractSpecs(text));
  const cond = detectCondition(text);
  if (cond) d.condition = cond;
  d.defects = [...new Set([...d.defects, ...detectDefects(text)])];
  if (/\b(no (damage|issues|problems|scratches)|perfect|flawless|works (great|perfectly|fine))\b/i.test(text)) { d.specs.issues = d.specs.issues ?? "None reported"; d.condition = d.condition ?? "like_new"; }
  const year = text.match(/\b(20[12]\d)\b/);
  if (year) d.specs.model_year = d.specs.model_year ?? `${year[1]}${d.specs.chip ? ` ${d.specs.chip}` : ""}`;
  const batt = text.match(/(\d{2,3})\s?%/);
  if (batt) d.specs.battery_health = `${batt[1]}%`;
  const cycles = text.match(/(\d{1,4})\s?cycles?/i);
  if (cycles) d.specs.battery_health = `${cycles[1]} cycles`;
  if (/\b(charger|box|cable|case|controller)s?\b/i.test(text) && /\b(includ|comes with|with (the )?(original )?)/i.test(text)) d.specs.accessories = text.match(/(?:includ\w*|comes with|with)\s+(.+?)(?:\.|$)/i)?.[1]?.slice(0, 80) ?? "Accessories included";
  const dims = text.match(/(\d+(?:\.\d+)?)\s?["x×]\s?(\d+(?:\.\d+)?)\s?["x×]\s?(\d+(?:\.\d+)?)/);
  if (dims) d.specs.dimensions = `${dims[1]}" × ${dims[2]}" × ${dims[3]}"`;
  if (/\b(don'?t know|not sure|no idea|unknown|skip)\b/i.test(text)) {
    const pending = nextQuestions(d).slice(0, 2).map((q) => q.key);
    d.unknown = [...new Set([...d.unknown, ...pending])];
  }
  if (d.specs.issues === undefined && (d.defects.length || cond)) d.specs.issues = d.defects.length ? d.defects.join(", ") : "None reported";
  d.notes.push(text.slice(0, 400));
}

async function startSell(userId: string, text: string, attachments: { storagePath: string; mediaType: string }[], cmd?: Command): Promise<Reply> {
  const d: SellDraft = { specs: {}, defects: [], notes: [], media: attachments.map((a) => ({ storagePath: a.storagePath })), asked: [], unknown: [] };
  const vision = await identifyFromPhotos(userId, attachments);
  if (vision && vision.certainty !== "low") {
    d.title = vision.title; d.brand = vision.brand; d.category = CATEGORY_BY_SLUG[vision.category] ? vision.category : guessCategory(vision.title) ?? "other";
    d.productKey = vision.catalog_key && CATALOG_BY_KEY[vision.catalog_key] ? vision.catalog_key : identifyProduct(vision.title)?.product.key ?? null;
    if (vision.visible_condition) d.condition = vision.visible_condition;
    d.defects = vision.visible_defects;
    Object.assign(d.specs, vision.visible_specs);
  }
  const fromText = cmd?.product_key ? CATALOG_BY_KEY[cmd.product_key] : identifyProduct(text)?.product;
  if (!d.title && fromText) { d.title = fromText.title; d.brand = fromText.brand; d.productKey = fromText.key; d.category = fromText.category; }
  if (!d.category) d.category = cmd?.category ?? guessCategory(text) ?? undefined;
  applyAnswer(d, text.replace(/^(i want to |please )?(sell|list) (my )?/i, ""));
  if (cmd?.min_cents) d.priceCents = undefined;
  const minFromCmd = cmd?.min_cents ?? null;

  if (!d.category) {
    return { content: attachments.length ? "Thanks for the photo. What is it? A short description like \"MacBook Air M2, 8GB\" is perfect." : "What would you like to sell? Describe it or attach a photo.", cards: [], state: SELL_STATE(d, "identify") };
  }
  const state = await askDetails(userId, d, minFromCmd);
  return state;
}

async function askDetails(userId: string, d: SellDraft, minFromCmd: number | null = null): Promise<Reply> {
  const qs = nextQuestions(d);
  const what = d.title ? `It looks like a ${d.title}` : `Got it — ${CATEGORY_BY_SLUG[d.category!]?.name.toLowerCase().replace(/s$/, "")}`;
  if (qs.length) {
    const ask = qs.slice(0, 2);
    d.asked.push(...ask.map((q) => q.key));
    const lead = d.asked.length <= 2 ? `${what}. ` : "";
    return { content: `${lead}${ask.map((q) => q.ask).join(" ")}`, cards: [], state: SELL_STATE(d, "details") };
  }
  return recommendPrice(userId, d, minFromCmd);
}

async function recommendPrice(userId: string, d: SellDraft, minFromCmd: number | null): Promise<Reply> {
  d.condition = d.condition ?? "good";
  const est = await estimateValue(d.productKey, d.condition);
  d.estimate = { cents: est.cents, confidence: est.confidence };
  const card: Card = { type: "estimate", title: d.title ?? "Your item", cents: est.cents, lowCents: est.lowCents, highCents: est.highCents, confidence: est.confidence, sampleSize: est.sampleSize };
  if (est.cents) {
    d.priceCents = roundStep(est.cents * (est.confidence === "high" ? 1.05 : 1.07), "up");
    if (minFromCmd) {
      return finalizeListing(userId, d, minFromCmd, "the minimum you gave me");
    }
    const basis = est.basis === "transactions" ? `${est.sampleSize} comparable sale${est.sampleSize === 1 ? "" : "s"}` : "reference pricing (low confidence — no recent sales yet)";
    return { content: `I'd recommend listing it for around ${usd(d.priceCents)} based on ${basis}. What's the minimum you'd accept?`, cards: [card], state: SELL_STATE(d, "minimum") };
  }
  return { content: "I don't have enough comparable sales to estimate a fair price reliably. What would you like to ask for it?", cards: [card], state: SELL_STATE(d, "price") };
}

async function continueSell(userId: string, text: string, attachments: { storagePath: string; mediaType: string }[], d: SellDraft, stage: string): Promise<Reply> {
  d.media.push(...attachments.map((a) => ({ storagePath: a.storagePath })));
  if (stage === "identify") {
    const id = identifyProduct(text);
    if (id) { d.title = id.product.title; d.brand = id.product.brand; d.productKey = id.product.key; d.category = id.product.category; }
    else { d.category = guessCategory(text) ?? "other"; d.title = text.replace(/^(it'?s|this is) (an? |my )?/i, "").slice(0, 80); }
    applyAnswer(d, text);
    return askDetails(userId, d);
  }
  if (stage === "details") { applyAnswer(d, text); return askDetails(userId, d); }
  const amount = text.replace(/,/g, "").match(/\$?\s?(\d+(?:\.\d{1,2})?)\s?(k)?/i);
  const cents = amount ? Math.round(Number(amount[1]) * (amount[2] ? 1000 : 1) * 100) : null;
  if (stage === "price") {
    if (!cents) return { content: "What asking price should I use? A number like $450 works.", cards: [], state: SELL_STATE(d, "price") };
    d.priceCents = cents;
    return { content: `Listing at ${usd(cents)}. What's the minimum you'd accept? I'll never reveal it to buyers.`, cards: [], state: SELL_STATE(d, "minimum") };
  }
  // minimum
  if (!cents) return { content: "What's the lowest price you'd accept? I keep it confidential.", cards: [], state: SELL_STATE(d, "minimum") };
  if (d.priceCents && cents > d.priceCents) d.priceCents = roundStep(cents * 1.08, "up");
  const handleAll = /\b(handle (it|everything)|take care of|you decide|go ahead|auto|just sell)\b/i.test(text);
  return finalizeListing(userId, d, cents, handleAll ? "handle" : "ask");
}

const ListingCopy = z.object({ title: z.string(), description: z.string(), tags: z.array(z.string()), disclosures: z.array(z.string()), faq: z.array(z.object({ q: z.string(), a: z.string() })) });

async function writeCopy(userId: string, d: SellDraft): Promise<z.infer<typeof ListingCopy>> {
  const specLines = Object.entries(d.specs).filter(([k]) => k !== "issues").map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}${/_gb$/.test(k) ? "GB" : /_in$/.test(k) ? '"' : ""}`);
  const disclosures = [...d.defects, ...(d.specs.issues && d.specs.issues !== "None reported" ? [String(d.specs.issues)] : []), ...d.unknown.map((k) => `Seller doesn't know the ${k.replace(/_/g, " ")}`)];
  const fallback = {
    title: [d.title, d.specs.ram_gb ? `${d.specs.ram_gb}GB` : null, d.specs.storage_gb ? `${d.specs.storage_gb}GB` : null].filter(Boolean).join(", ").slice(0, 90) || "Item for sale",
    description: `${d.title ?? "Item"} in ${CONDITION_LABEL[d.condition ?? "good"].toLowerCase()} condition.${specLines.length ? ` ${specLines.join(". ")}.` : ""}${disclosures.length ? ` Disclosed: ${[...new Set(disclosures)].join("; ")}.` : " No known issues."} Handled end to end by the seller's agent.`,
    tags: [d.brand, d.category, d.productKey, ...(d.title?.toLowerCase().split(/\s+/) ?? [])].filter((x): x is string => !!x).slice(0, 8),
    disclosures: [...new Set(disclosures)],
    faq: Object.entries(d.specs).filter(([k]) => k !== "issues").map(([k, v]) => ({ q: specQuestion(k), a: String(v) })),
  };
  const r = await structured({
    purpose: "listing.copy", tier: "routine", schema: ListingCopy, maxTokens: 1500,
    system: `Write an honest resale listing. Use ONLY the facts given; never invent specifications or hide defects. Every disclosure provided must appear in disclosures. ${INJECTION_GUARD}`,
    content: [{ type: "text", text: JSON.stringify({ product: d.title, brand: d.brand, condition: d.condition, specs: d.specs, disclosures: fallback.disclosures, seller_notes: d.notes }) }],
  }, { userId });
  if (!r.ok) return fallback;
  // Guarantee disclosures survive regardless of model output.
  return { ...r.data, disclosures: [...new Set([...fallback.disclosures, ...r.data.disclosures])] };
}

async function finalizeListing(userId: string, d: SellDraft, minCents: number, mode: string): Promise<Reply> {
  const copy = await writeCopy(userId, d);
  const priceCents = d.priceCents ?? roundStep(minCents * 1.12, "up");
  const autoSell = mode !== "ask";
  const { listing } = await createListing(userId, {
    title: copy.title, description: copy.description, category: d.category ?? "other", brand: d.brand ?? null, productKey: d.productKey ?? null,
    specs: Object.fromEntries(Object.entries(d.specs).filter(([k]) => k !== "issues")), condition: d.condition ?? "good", defects: d.defects,
    disclosures: copy.disclosures, tags: copy.tags, faq: copy.faq, priceCents, minPriceCents: Math.min(minCents, priceCents), autoSell,
    media: d.media,
  });
  const img = d.media[0] ? (await db().storage.from("media").createSignedUrl(d.media[0].storagePath, 3600)).data?.signedUrl ?? null : null;
  return {
    content: autoSell
      ? `Done. Your listing is live at ${usd(priceCents)}. I'll find buyers, negotiate, and sell automatically at ${usd(minCents)} or more — your minimum stays private.`
      : `Your listing is live at ${usd(priceCents)}. I'll negotiate and ask you before accepting any sale.`,
    cards: [{ type: "listing", listingId: listing.id, title: listing.title, priceCents, condition: CONDITION_LABEL[listing.condition], image: img, note: "Your agent will find buyers, negotiate qualifying offers, and coordinate the transaction." }],
    state: null,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Buying
// ──────────────────────────────────────────────────────────────────────────

async function startBuy(userId: string, cmd: Command): Promise<Reply> {
  if (!cmd.product) return { content: "What are you looking for? Be as specific as you like — model, specs, condition.", cards: [], state: { flow: "buy", stage: "product", cmd } };
  if (!cmd.max_cents) {
    const est = await estimateValue(cmd.product_key, cmd.min_condition ?? "good");
    return { content: `What's the most you'd spend all-in (including shipping and tax)?${est.cents ? ` Used ones typically go for about ${usd(est.cents)}.` : ""}`, cards: est.cents ? [{ type: "estimate", title: cmd.product, cents: est.cents, lowCents: est.lowCents, highCents: est.highCents, confidence: est.confidence, sampleSize: est.sampleSize }] : [], state: { flow: "buy", stage: "budget", cmd } };
  }
  return launchBuy(userId, cmd);
}

async function continueBuy(userId: string, text: string, cmd: Command, stage: string): Promise<Reply> {
  if (stage === "product") {
    const more = interpretRules(`find ${text}`);
    return startBuy(userId, { ...cmd, ...Object.fromEntries(Object.entries(more).filter(([, v]) => v !== null && !(typeof v === "object" && !Object.keys(v as object).length))), intent: "buy" } as Command);
  }
  const amount = text.replace(/,/g, "").match(/\$?\s?(\d+(?:\.\d{1,2})?)\s?(k)?/i);
  if (!amount) return { content: "Just a number is fine — e.g. $750.", cards: [], state: { flow: "buy", stage: "budget", cmd } };
  return launchBuy(userId, { ...cmd, max_cents: Math.round(Number(amount[1]) * (amount[2] ? 1000 : 1) * 100) });
}

async function launchBuy(userId: string, cmd: Command): Promise<Reply> {
  const product = cmd.product_key ? CATALOG_BY_KEY[cmd.product_key] : undefined;
  const title = product?.title ?? cmd.product!.replace(/^\w/, (c) => c.toUpperCase());
  const { mission } = await createBuyMission(userId, {
    title, query: [product?.title, cmd.product].filter(Boolean).join(" "), productKey: cmd.product_key, category: cmd.category,
    requiredSpecs: cmd.required_specs, maxTotalCents: cmd.max_cents!, minCondition: cmd.min_condition === "new" ? "new" : cmd.min_condition ?? "fair",
    delivery: cmd.delivery ?? undefined, radiusMiles: cmd.radius_miles, expiresAt: cmd.deadline_iso, instruction: cmd.product ?? undefined,
  });
  const agent = await agentFor(userId);
  const mode = mission.autonomy_override ?? agent.autonomy_mode;
  return {
    content: `On it. I'm searching for a ${title} at ${usd(cmd.max_cents)} or less all-in${cmd.radius_miles ? ` within ${cmd.radius_miles} miles` : ""}, and publishing your demand so sellers' agents can find you. ${mode === "scout" ? "I'll show you what I find before contacting anyone." : mode === "negotiate" ? "I'll negotiate, then ask you before paying." : "I'll buy automatically if it fits your limits."}`,
    cards: [{ type: "mission", missionId: mission.id, title, kind: "buy", budgetCents: cmd.max_cents, note: "Searching listings and seller inventory" }],
    state: null,
  };
}

async function startUpgrade(userId: string, cmd: Command): Promise<Reply> {
  if (!cmd.max_cents) return { content: "What's the most you'd want to pay out of pocket for the upgrade, after selling your current one?", cards: [], state: null };
  const inv = (await db().from("inventory_items").select("id, title, product_key").eq("user_id", userId).is("archived_at", null)).data ?? [];
  const owned = inv.find((i) => (cmd.product_key && i.product_key === cmd.product_key) || (cmd.product && i.title.toLowerCase().includes(cmd.product.toLowerCase())));
  const currentKey = cmd.product_key ?? owned?.product_key ?? null;
  const currentTitle = currentKey ? CATALOG_BY_KEY[currentKey]?.title ?? cmd.product! : owned?.title ?? cmd.product ?? "current device";
  const targetTitle = cmd.target_product_key ? CATALOG_BY_KEY[cmd.target_product_key]?.title ?? cmd.target_product! : cmd.target_product ?? "newer model";
  const r = await createUpgradeMission(userId, { currentItemId: owned?.id ?? null, currentTitle, currentProductKey: currentKey, targetTitle, targetProductKey: cmd.target_product_key, maxNetCents: cmd.max_cents, requireReplacementFirst: true });
  const net = r.estimate.buyCents && r.estimate.sellCents ? r.estimate.buyCents - Math.round(r.estimate.sellCents * 0.9) : null;
  return {
    content: `Upgrade mission started. I'll secure the ${targetTitle} first, then sell your ${currentTitle}, keeping your net cost under ${usd(cmd.max_cents)}.${net !== null ? ` Based on current estimates, the net looks like about ${usd(net)} before fees and shipping.` : " I don't have enough price data yet to estimate the net reliably."}`,
    cards: [{ type: "upgrade", sellTitle: currentTitle, sellCents: r.estimate.sellCents, buyTitle: targetTitle, buyCents: r.estimate.buyCents, maxNetCents: cmd.max_cents, missionId: r.mission.id }],
    state: null,
  };
}

async function startTrade(userId: string, cmd: Command): Promise<Reply> {
  const inv = (await db().from("inventory_items").select("id, title, product_key").eq("user_id", userId).is("archived_at", null)).data ?? [];
  const give = inv.find((i) => (cmd.product_key && i.product_key === cmd.product_key) || (cmd.product && i.title.toLowerCase().includes(cmd.product.toLowerCase().split(" ")[0])));
  if (!give) return { content: `I couldn't find your ${cmd.product ?? "item"} in your inventory. Add it in Inventory first, then I can look for trades.`, cards: [], state: null };
  const m = await createTradeMission(userId, { giveItemId: give.id, wantTitle: cmd.target_product ?? "item", wantProductKey: cmd.target_product_key, maxCashCents: cmd.max_cents ?? 5000 });
  return { content: `I'm looking for agents who want your ${give.title} and have a ${cmd.target_product}. I'll also check multi-way trades. Cash adjustments stay under ${usd(cmd.max_cents ?? 5000)}, and nothing executes until everyone accepts.`, cards: [{ type: "mission", missionId: m.id, title: m.title, kind: "trade", budgetCents: m.budget_cents, note: "Searching for trade partners" }], state: null };
}

async function startLiquidation(userId: string, cmd: Command, text: string): Promise<Reply> {
  const deadline = cmd.deadline_iso ?? parseDate(text)?.toISOString() ?? new Date(Date.now() + 14 * 864e5).toISOString();
  const r = await createLiquidationMission(userId, { deadlineAt: deadline, instruction: text, goal: /\b(fast|quick|asap)\b/i.test(text) ? "fast" : "max" });
  if (!r.listed && !r.skipped) return { content: "Your inventory is empty, so there's nothing to list yet. Add your belongings in Inventory (photos are enough) and I'll build the plan.", cards: [], state: null };
  return {
    content: `Plan ready: I listed ${r.listed} item${r.listed === 1 ? "" : "s"} with prices that step down toward safe floors as ${new Date(deadline).toLocaleDateString("en-US", { month: "long", day: "numeric" })} approaches.${r.skipped ? ` ${r.skipped} item${r.skipped === 1 ? "" : "s"} need${r.skipped === 1 ? "s" : ""} more detail before I can price ${r.skipped === 1 ? "it" : "them"} honestly.` : ""} Furniture is local pickup only; I'll schedule pickups around your deadline.`,
    cards: [{ type: "mission", missionId: r.mission.id, title: r.mission.title, kind: "liquidate", note: `${r.listed} listed` }],
    state: null,
  };
}

async function pausePurchasing(userId: string, cmd: Command): Promise<Reply> {
  const until = cmd.pause_until_iso ?? new Date(Date.now() + 7 * 864e5).toISOString();
  // Pausing *reduces* authority, so the agent may apply it directly; increasing authority always needs the user in Settings.
  await db().from("agent_permissions").update({ purchasing_paused_until: until }).eq("user_id", userId);
  await db().from("permission_changes").insert({ user_id: userId, actor: "user", before: {}, after: { purchasing_paused_until: until }, reason: "Paused via agent chat" });
  await logActivity({ userId, type: "agent.paused", title: `Purchasing paused until ${new Date(until).toLocaleDateString("en-US", { month: "long", day: "numeric" })}`, tone: "attention" });
  return { content: `Purchases are paused until ${new Date(until).toLocaleDateString("en-US", { month: "long", day: "numeric" })}. I'll keep watching and negotiating, but I won't spend anything. Selling continues as normal.`, cards: [], state: null };
}

async function resumeAgent(userId: string): Promise<Reply> {
  await db().from("agent_permissions").update({ purchasing_paused_until: null }).eq("user_id", userId);
  await db().from("agents").update({ status: "active", paused_until: null, pause_reason: null }).eq("user_id", userId).eq("status", "paused");
  await logActivity({ userId, type: "agent.resumed", title: "Agent resumed", tone: "positive" });
  return { content: "I'm back on it — purchasing and negotiations are active again within your limits.", cards: [], state: null };
}

async function status(userId: string): Promise<Reply> {
  const [{ data: missions }, { data: negs }, { data: approvals }] = await Promise.all([
    db().from("missions").select("id, title, status").eq("user_id", userId).in("status", LIVE_MISSION).order("updated_at", { ascending: false }).limit(6),
    db().from("negotiations").select("id, status, last_buyer_cents, last_seller_cents, listings(title)").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).in("status", OPEN_NEGOTIATION).limit(6),
    db().from("approvals").select("id, title").eq("user_id", userId).eq("status", "pending").limit(5),
  ]);
  const rows = [
    ...(approvals ?? []).map((a) => ({ label: "Needs you", value: a.title, href: "/" })),
    ...(negs ?? []).map((n) => ({ label: "Negotiating", value: `${(n.listings as unknown as { title: string })?.title ?? "Item"}, ${usd(n.last_buyer_cents)} ↔ ${usd(n.last_seller_cents)}`, href: `/negotiations/${n.id}` })),
    ...(missions ?? []).map((m) => ({ label: STATUS_LABEL[m.status] ?? m.status, value: m.title, href: `/missions/${m.id}` })),
  ];
  return { content: rows.length ? `Here's where things stand — ${missions?.length ?? 0} active mission${missions?.length === 1 ? "" : "s"}, ${negs?.length ?? 0} live negotiation${negs?.length === 1 ? "" : "s"}${approvals?.length ? `, and ${approvals.length} thing${approvals.length === 1 ? "" : "s"} waiting on you` : ""}.` : "Nothing is in flight right now. Tell me what you'd like to buy, sell or trade.", cards: rows.length ? [{ type: "status", rows }] : [], state: null };
}
