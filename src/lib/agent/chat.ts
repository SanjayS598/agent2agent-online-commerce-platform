import "server-only";
import { db, must } from "@/lib/supabase/admin";
import { CATALOG_BY_KEY, CONDITION_LABEL, identifyProduct, type Condition } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { log } from "@/lib/log";
import { interpret, interpretRules, parseDate, type Command } from "@/lib/ai/interpret";
import { estimateValue } from "@/lib/domain/pricing";
import { createBuyMission, createUpgradeMission, agentFor } from "@/lib/domain/missions";
import { createTradeMission } from "@/lib/domain/trading";
import { logActivity } from "@/lib/domain/activity";
import { LIVE_MISSION, OPEN_NEGOTIATION, STATUS_LABEL } from "@/lib/domain/states";
import { recordSignal } from "@/lib/recs/engine";

export type Card =
  | { type: "listing"; listingId: string; title: string; priceCents: number; condition: string; image?: string | null; note: string }
  | { type: "mission"; missionId: string; title: string; kind: string; budgetCents?: number | null; note: string }
  | { type: "estimate"; title: string; cents: number | null; lowCents: number | null; highCents: number | null; confidence: string; sampleSize: number }
  | { type: "upgrade"; sellTitle: string; sellCents: number | null; buyTitle: string; buyCents: number | null; maxNetCents: number; missionId: string }
  | { type: "link"; title: string; note: string; href: string }
  | { type: "suggestions"; items: string[] }
  | { type: "status"; rows: { label: string; value: string; href?: string }[] };

type ChatState = { flow: "buy"; stage: "budget" | "product"; cmd: Command } | null;

export interface Reply { content: string; cards: Card[]; state: ChatState }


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
    const err = e as Error & { status?: number }, ours = !err.status || err.status >= 500;
    if (ours) log.error("chat failed", { userId, error: err.message });
    reply = { content: ours ? "Something went wrong on our side, so I didn't do that. Try again in a minute." : `I couldn't do that: ${err.message}`, cards: [], state: null };
  }
  const row = must(await db().from("chat_messages").insert({ user_id: userId, thread, role: "agent", content: reply.content, cards: reply.cards, state: reply.state }).select("id").single(), "chat out");
  return { ...reply, id: row.id };
}

async function route(userId: string, text: string, attachments: { storagePath: string; mediaType: string }[], state: ChatState): Promise<Reply> {
  const t = text.toLowerCase().trim();
  if (/^(cancel|never ?mind|stop that|start over)\b/.test(t) && state) return { content: "Dropped. What else can I do?", cards: [], state: null };
  if (state?.flow === "buy") return continueBuy(userId, text, state.cmd, state.stage);
  if (attachments.length && !/\b(find|buy|looking for)\b/.test(t)) return startSell(userId, text);

  const cmd = await interpret(text, userId);
  switch (cmd.intent) {
    case "sell": return startSell(userId, text, cmd);
    case "buy": void recordSignal(userId, "search", { productKey: cmd.product_key ?? null, category: cmd.category ?? null, query: cmd.product ?? text }); return startBuy(userId, cmd);
    case "upgrade": return startUpgrade(userId, cmd);
    case "trade": return startTrade(userId, cmd);
    case "liquidate": return startBulkSale(userId, cmd, text);
    case "pause_purchasing": return pausePurchasing(userId, cmd);
    case "resume": return resumeAgent(userId);
    case "set_autonomy": return { content: `Changing autonomy affects what I can do with your money, so only you can change it, in Agent settings.`, cards: [{ type: "link", title: "Open agent settings", note: "Autonomy and limits", href: "/settings?tab=agent" }], state: null };
    case "status": return status(userId, text);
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
  if (!items?.length) return { content: "You haven't added anything yet. Tell me what you own, like \"what's my iPhone 15 Pro worth?\", or add it to your inventory and I'll track its value.", cards: [{ type: "suggestions", items: ["What's my MacBook Air M2 worth?", "Sell something"] }], state: null };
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
    cards: [{ type: "status", rows }, { type: "suggestions", items: hot.length ? [`Sell my ${hot[0].title}`, "Sell my listings by next month"] : ["Sell my listings by next month", "What are you working on?"] }],
    state: null,
  };
}

function help(): Reply {
  return {
    content: "Tell me an outcome and I'll handle the rest. I can buy, sell, upgrade, trade, or sell a group of listings by a deadline, negotiating with other agents within the limits you've set.",
    cards: [{ type: "suggestions", items: ["Find me a MacBook Air M4 under $800", "Sell my old gaming PC for at least $600", "Upgrade my iPhone for less than $200 out of pocket", "What are you working on?"] }],
    state: null,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Selling: the person writes and publishes the listing, the agent takes over afterwards
// ──────────────────────────────────────────────────────────────────────────

async function startSell(userId: string, text: string, cmd?: Command): Promise<Reply> {
  const product = cmd?.product_key ? CATALOG_BY_KEY[cmd.product_key] : identifyProduct(text)?.product;
  const typed = cmd?.product ?? (text.match(/\b(?:sell|list)\s+(?:my |an? |the )?(?:old )?(.{3,80}?)(?:\s+for\b|\.|,|$)/i)?.[1] || null);
  const { data: items } = await db().from("inventory_items").select("id, title, product_key, never_sell, visibility").eq("user_id", userId).is("archived_at", null).limit(100);
  const owned = (items ?? []).find((i) => (product && i.product_key === product.key) || (typed && i.title.toLowerCase().includes(typed.toLowerCase())));
  if (owned?.never_sell) return { content: `You marked your ${owned.title} as never sell, so I'll leave it alone. You can change that in your inventory.`, cards: [{ type: "link", title: "Open inventory", note: owned.title, href: "/inventory" }], state: null };
  if (owned?.visibility === "listed") return { content: `Your ${owned.title} is already listed, and I'm working on it.`, cards: [{ type: "link", title: "See your listings", note: owned.title, href: "/listings" }], state: null };
  const q = new URLSearchParams();
  if (owned) q.set("item", owned.id); else if (product || typed) q.set("title", product?.title ?? typed!);
  if (cmd?.min_cents) q.set("min", String(cmd.min_cents));
  return {
    content: `You write the listing, so buyers only ever read what you've confirmed. I'll help with the price if you want it, and once you publish I take over: finding buyers, answering them, negotiating and arranging delivery.${cmd?.min_cents ? ` I'll carry over your ${usd(cmd.min_cents)} minimum.` : ""}`,
    cards: [{ type: "link", title: `List ${owned?.title ?? product?.title ?? "your item"}`, note: "Takes about two minutes", href: `/listings/new${q.size ? `?${q}` : ""}` }], state: null,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Buying
// ──────────────────────────────────────────────────────────────────────────

async function startBuy(userId: string, cmd: Command): Promise<Reply> {
  if (!cmd.product) return { content: "What are you looking for? Be as specific as you like: model, specs, condition.", cards: [], state: { flow: "buy", stage: "product", cmd } };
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
  if (!amount) return { content: "Just a number is fine, like $750.", cards: [], state: { flow: "buy", stage: "budget", cmd } };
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
  const r = await createUpgradeMission(userId, { currentItemId: owned?.id ?? null, currentTitle, currentProductKey: currentKey, targetTitle, targetProductKey: cmd.target_product_key, maxNetCents: cmd.max_cents, requireReplacementFirst: true, alternatives: [] });
  const net = r.estimate.buyCents && r.estimate.sellCents ? r.estimate.buyCents - Math.round(r.estimate.sellCents * 0.9) : null;
  return {
    content: `Upgrade mission started. I'll look for the ${targetTitle} and keep your net cost at or under ${usd(cmd.max_cents)}. ${r.needsListing ? `Prepare the listing for your ${currentTitle} and I'll sell it.` : `Your ${currentTitle} is already listed, so I'll work on both.`}${net !== null ? ` Based on current estimates, the net looks like about ${usd(net)} before fees and shipping.` : " I don't have enough price data yet to estimate the net reliably."}`,
    cards: [{ type: "upgrade", sellTitle: currentTitle, sellCents: r.estimate.sellCents, buyTitle: targetTitle, buyCents: r.estimate.buyCents, maxNetCents: cmd.max_cents, missionId: r.mission.id }, ...(r.needsListing ? [{ type: "link" as const, title: `List your ${currentTitle}`, note: "Needed to fund the upgrade", href: `/listings/new?mission=${r.mission.id}${owned ? `&item=${owned.id}` : ""}` }] : [])],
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

async function startBulkSale(userId: string, cmd: Command, text: string): Promise<Reply> {
  const deadline = cmd.deadline_iso ?? parseDate(text)?.toISOString();
  const { count } = await db().from("listings").select("id", { count: "exact", head: true }).eq("seller_user_id", userId).in("status", ["active", "draft"]);
  if (!count) return { content: "I can sell a group of listings by one deadline, but you'll need to create the listings first. Start with the item worth most.", cards: [{ type: "link", title: "Create a listing", note: "Each item gets its own", href: "/listings/new" }], state: null };
  return { content: `You have ${count} ${count === 1 ? "listing" : "listings"} I can sell as a group${deadline ? ` by ${new Date(deadline).toLocaleDateString("en-US", { month: "long", day: "numeric" })}` : ""}. Choose which ones, and the least you'd take in total.`, cards: [{ type: "link", title: "Set up a bulk sale", note: `${count} to choose from`, href: `/missions/new?kind=liquidate${deadline ? `&deadline=${deadline.slice(0, 10)}` : ""}` }], state: null };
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
  return { content: "I'm back on it. Purchasing and negotiations are active again, within your limits.", cards: [], state: null };
}

/** The missions a question is about: the ones it names, or all of them. "mac" is enough for a MacBook. */
export function askedAbout<T extends { title: string }>(text: string, missions: T[]): T[] {
  const said = text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["the", "any", "for", "how", "you", "did", "find", "search", "are", "and", "new", "yet"].includes(w));
  const hit = missions.filter((m) => m.title.toLowerCase().split(/[^a-z0-9]+/).some((t) => t.length > 2 && said.some((w) => t.startsWith(w) || w.startsWith(t))));
  return hit.length ? hit : missions;
}

export interface SearchFacts { title: string; budgetCents: number | null; started: boolean; paused: boolean; talks: { theirCents: number | null }[]; fits: { priceCents: number }[]; othersListed: number }
/** One search in plain words, including when there's nothing to show and why. */
export function searchLine(s: SearchFacts) {
  const goal = `${s.title}${s.budgetCents ? ` under ${usd(s.budgetCents)}` : ""}`, best = (c: (number | null)[]) => { const n = c.filter((x): x is number => !!x); return n.length ? Math.min(...n) : null; };
  if (!s.started) return `My search for **${goal}** never started properly, so it can't find anything. Cancel that mission and ask me again.`;
  const wait = s.paused ? " That mission is paused, so I'm not looking until you resume it." : "";
  if (s.talks.length) { const low = best(s.talks.map((t) => t.theirCents)); return `**${goal}**: I'm negotiating with ${s.talks.length} seller${s.talks.length === 1 ? "" : "s"}.${low ? ` The lowest price ${s.talks.length === 1 ? "they've" : "anyone has"} asked so far is ${usd(low)}.` : ""}${wait}`; }
  if (s.fits.length) return `**${goal}**: I found ${s.fits.length} that fit${s.fits.length === 1 ? "s" : ""}, ${s.fits.length === 1 ? "at" : "from"} ${usd(best(s.fits.map((x) => x.priceCents))!)}.${wait}`;
  return `**${goal}**: nothing yet. ${s.othersListed ? `Other people have ${s.othersListed} item${s.othersListed === 1 ? "" : "s"} listed right now, and none of them fit.` : "Nobody else has anything listed on Amidly right now."}${wait || " I'll get to work the moment one is listed."}`;
}

async function status(userId: string, text: string): Promise<Reply> {
  const [{ data: all }, { data: negs }, { data: approvals }, { count: othersListed }] = await Promise.all([
    db().from("missions").select("id, title, status, kind, budget_cents").eq("user_id", userId).in("status", LIVE_MISSION).order("updated_at", { ascending: false }).limit(6),
    db().from("negotiations").select("id, status, buyer_user_id, buyer_mission_id, last_buyer_cents, last_seller_cents, listings(title)").or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`).in("status", OPEN_NEGOTIATION).limit(20),
    db().from("approvals").select("id, title").eq("user_id", userId).eq("status", "pending").limit(5),
    db().from("listings").select("id", { count: "exact", head: true }).eq("status", "active").eq("flagged", false).eq("is_seeded", false).neq("seller_user_id", userId),
  ]);
  const missions = askedAbout(text, all ?? []), buys = missions.filter((m) => m.kind === "buy"), ids = buys.map((m) => m.id);
  const { data: intents } = ids.length ? await db().from("buying_intents").select("id, mission_id").in("mission_id", ids) : { data: [] };
  const { data: matches } = intents?.length ? await db().from("matches").select("intent_id, score, listings(id, title, price_cents, condition, status, flagged)").in("intent_id", intents.map((i) => i.id)).not("listing_id", "is", null).order("score", { ascending: false }).limit(60) : { data: [] };
  type Found = { id: string; title: string; price_cents: number; condition: string; status: string; flagged: boolean };
  const lines: string[] = [], cards: Card[] = [];
  if (approvals?.length) lines.push(`${approvals.length} thing${approvals.length === 1 ? " needs" : "s need"} your OK.`);
  for (const m of buys) {
    const intent = intents?.find((i) => i.mission_id === m.id);
    const found = (matches ?? []).filter((x) => x.intent_id === intent?.id).map((x) => x.listings as unknown as Found | null).filter((l): l is Found => l?.status === "active" && !l.flagged);
    lines.push(searchLine({ title: m.title, budgetCents: m.budget_cents, started: !!intent, paused: m.status === "PAUSED", talks: (negs ?? []).filter((n) => n.buyer_mission_id === m.id).map((n) => ({ theirCents: n.last_seller_cents })), fits: found.map((l) => ({ priceCents: l.price_cents })), othersListed: othersListed ?? 0 }));
    for (const l of found.slice(0, 3)) cards.push({ type: "listing", listingId: l.id, title: l.title, priceCents: l.price_cents, condition: l.condition, note: `For ${m.title}` });
  }
  const others = missions.length - buys.length, selling = (negs ?? []).filter((n) => n.buyer_user_id !== userId).length;
  if (others) lines.push(`${others} other mission${others === 1 ? " is" : "s are"} under way.`);
  if (selling && missions.length === (all ?? []).length) lines.push(`${selling} buyer${selling === 1 ? " is" : "s are"} negotiating for things you're selling.`);
  const rows = [
    ...(approvals ?? []).map((a) => ({ label: "Needs you", value: a.title, href: "/" })),
    ...(negs ?? []).slice(0, 6).map((n) => ({ label: "Negotiating", value: `${(n.listings as unknown as { title: string })?.title ?? "Item"}, ${usd(n.last_buyer_cents)} ↔ ${usd(n.last_seller_cents)}`, href: `/negotiations/${n.id}` })),
    ...missions.map((m) => ({ label: m.kind === "buy" && !intents?.some((i) => i.mission_id === m.id) ? "Not working" : STATUS_LABEL[m.status] ?? m.status, value: m.title, href: `/missions/${m.id}` })),
  ];
  return { content: lines.length ? lines.join("\n\n") : "Nothing is in flight right now. Tell me what you'd like to buy, sell or trade.", cards: rows.length ? [...cards, { type: "status", rows }] : [], state: null };
}
