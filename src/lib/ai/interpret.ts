import "server-only";
import { z } from "zod";
import { CATALOG, CATALOG_BY_KEY, CATEGORIES, CATEGORY_BY_SLUG, detectCondition, extractSpecs, guessCategory, identifyProduct, type Condition } from "@/lib/catalog";
import { structured } from "./gateway";

/** Structured marketplace operation derived from a natural-language instruction. */
export const Command = z.object({
  intent: z.enum(["buy", "sell", "upgrade", "trade", "liquidate", "pause_purchasing", "resume", "status", "valuation", "set_autonomy", "mission", "help", "smalltalk"]).describe("valuation = the user asks what something they own is worth. status = they ask how things are going, how a search or deal is coming along, or what their agent has found so far, even if they name the product. mission = they want something done about a mission or negotiation they already have: try again, push harder, change its limit, pause, resume or cancel it. buy = only something new that no listed mission covers, or when they plainly ask for another one"),
  product: z.string().nullable().describe("What the user wants to buy or sell, as they named it"),
  product_key: z.string().nullable().describe("Catalog key if confidently known, else null"),
  target_product: z.string().nullable().describe("For upgrades/trades: what they want to get"),
  target_product_key: z.string().nullable(),
  category: z.string().nullable().describe(`Exactly one of: ${CATEGORIES.map((c) => c.slug).join(", ")}. Null if none fits`),
  max_cents: z.number().int().nullable().describe("Upper bound in cents (budget, 'under', 'no more than')"),
  min_cents: z.number().int().nullable().describe("Lower bound in cents ('at least', minimum sale price)"),
  radius_miles: z.number().nullable(),
  deadline_iso: z.string().nullable().describe("ISO date if a deadline is mentioned"),
  min_condition: z.enum(["new", "like_new", "good", "fair", "poor"]).nullable(),
  required_specs: z.record(z.string(), z.union([z.string(), z.number()])).describe("Only ram_gb, storage_gb and size_in, as numbers, and only if the user stated them"),
  autonomy: z.enum(["scout", "negotiate", "autonomous"]).nullable(),
  pause_until_iso: z.string().nullable(),
  delivery: z.enum(["ship", "pickup", "either"]).nullable(),
  mission_number: z.number().int().nullable().describe("The number, in the list of their missions, of the one they mean. Use the conversation to work out what 'it' or 'that one' is"),
  mission_change: z.enum(["retry", "set_limit", "pause", "resume", "cancel", "look"]).nullable().describe("For intent mission. retry = negotiate or search again. set_limit = a new most they'd pay, in max_cents. look = they only named it"),
});
export type Command = z.infer<typeof Command>;

const money = (s: string) => {
  const m = s.replace(/,/g, "").match(/\$?\s?(\d+(?:\.\d{1,2})?)\s?(k)?/i);
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2] ? 1000 : 1) * 100);
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function parseDate(text: string, now = new Date()): Date | null {
  const t = text.toLowerCase();
  const md = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (md) {
    const mo = MONTHS.indexOf(md[1].slice(0, 3));
    const d = new Date(now.getFullYear(), mo, Number(md[2]), 23, 59);
    if (d < now) d.setFullYear(d.getFullYear() + 1);
    return d;
  }
  const rel = t.match(/\bin (a|one|two|three|four|\d+) (day|week|month)s?\b/);
  if (rel) {
    const n = { a: 1, one: 1, two: 2, three: 3, four: 4 }[rel[1] as "a"] ?? Number(rel[1]);
    const d = new Date(now);
    if (rel[2] === "day") d.setDate(d.getDate() + n);
    if (rel[2] === "week") d.setDate(d.getDate() + 7 * n);
    if (rel[2] === "month") d.setMonth(d.getMonth() + n);
    return d;
  }
  if (/\bnext month\b/.test(t)) return new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (/\bnext week\b/.test(t)) { const d = new Date(now); d.setDate(d.getDate() + 7); return d; }
  if (/\btomorrow\b/.test(t)) { const d = new Date(now); d.setDate(d.getDate() + 1); return d; }
  if (/\bend of (the )?month\b/.test(t)) return new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59);
  return null;
}

/** Newest model in the same family, e.g. "iPhone" → iPhone 17. */
function familyFlagship(text: string): string | null {
  const t = text.toLowerCase();
  if (/iphone/.test(t)) return "iphone-17";
  if (/macbook air/.test(t)) return "macbook-air-m4-13";
  if (/macbook pro/.test(t)) return "macbook-pro-14-m4";
  if (/ipad pro/.test(t)) return "ipad-pro-m4";
  if (/pixel/.test(t)) return "pixel-10-pro";
  if (/playstation|ps5/.test(t)) return "ps5-pro";
  if (/switch/.test(t)) return "switch-2";
  return null;
}

export function interpretRules(text: string, now = new Date()): Command {
  const t = text.toLowerCase().trim();
  const cmd: Command = {
    intent: "smalltalk", product: null, product_key: null, target_product: null, target_product_key: null, category: null,
    max_cents: null, min_cents: null, radius_miles: null, deadline_iso: null, min_condition: null, required_specs: {}, autonomy: null,
    pause_until_iso: null, delivery: null, mission_number: null, mission_change: null,
  };
  const maxM = t.match(/(?:under|below|less than|no more than|at most|max(?:imum)?(?: of)?|budget(?: of| is)?|up to|for)\s+\$?\s?[\d,.]+k?/);
  const minM = t.match(/(?:at least|no less than|minimum(?: of)?|min(?:imum)?|not less than|more than)\s+\$?\s?[\d,.]+k?/);
  if (maxM) cmd.max_cents = money(maxM[0].replace(/^[a-z ]+/, ""));
  if (minM) cmd.min_cents = money(minM[0].replace(/^[a-z ]+/, ""));
  const radius = t.match(/within\s+(\d+)\s*(mi|miles?)/);
  if (radius) { cmd.radius_miles = Number(radius[1]); cmd.delivery = "either"; }
  if (/\b(local|pick ?up|nearby|near me)\b/.test(t)) cmd.delivery = "pickup";
  const date = parseDate(t, now);
  if (date && /\b(before|by|until|in|next|end of)\b/.test(t)) cmd.deadline_iso = date.toISOString();
  const cond = detectCondition(t);
  if (cond) cmd.min_condition = cond;
  cmd.required_specs = Object.fromEntries(Object.entries(extractSpecs(text)).filter(([k]) => ["ram_gb", "storage_gb", "chip", "size_in"].includes(k)));

  const set = (field: "product" | "target_product", s: string) => {
    const id = identifyProduct(s);
    if (field === "product") { cmd.product = s.trim(); cmd.product_key = id?.product.key ?? null; cmd.category = id?.product.category ?? guessCategory(s); }
    else { cmd.target_product = s.trim(); cmd.target_product_key = id?.product.key ?? familyFlagship(s); }
  };
  const strip = (s: string) => s.replace(/\b(under|below|less than|no more than|at most|for|within|before|by|at least|minimum|max(imum)?|budget|out of pocket|and maximize.*|for me|please)\b.*$/i, "").replace(/^(a|an|the|my|me|some|good|new)\s+/i, "").replace(/^(a|an|the|my|me|some|good|new)\s+/i, "").trim();

  if (/\b(what('?s| is| are)\b.*\bworth|how much (is|are|could i get|would i get|can i get|will i get)\b.*\b(my|for)\b|value (of )?my|appraise|valuation)\b/.test(t) && !/\b(buy|find me|looking for)\b/.test(t)) {
    cmd.intent = "valuation";
    const id = identifyProduct(text);
    if (id) { cmd.product = id.product.title; cmd.product_key = id.product.key; cmd.category = id.product.category; }
    cmd.min_condition = detectCondition(text);
    return cmd;
  }
  if (/\b(stop|pause|halt|freeze|no more)\b.*\b(purchas|buy|spend)/.test(t) || /\bstop making purchases\b/.test(t)) {
    cmd.intent = "pause_purchasing";
    cmd.pause_until_iso = (date ?? new Date(now.getTime() + 7 * 864e5)).toISOString();
    return cmd;
  }
  if (/\b(resume|unpause|start buying again|turn (purchases|buying) back on)\b/.test(t)) { cmd.intent = "resume"; return cmd; }
  if (/\b(go|switch to|set( my agent)? to|be)\s+(fully )?autonomous\b/.test(t) || /\bscout mode\b/.test(t) || /\bnegotiate mode\b/.test(t)) {
    cmd.intent = "set_autonomy";
    cmd.autonomy = /autonomous/.test(t) ? "autonomous" : /scout/.test(t) ? "scout" : "negotiate";
    return cmd;
  }
  if (/\bsell (everything|it all|all (of )?my|my whole)\b/.test(t) || /\b(moving|liquidat)/.test(t) && /\bsell\b/.test(t)) {
    cmd.intent = "liquidate";
    if (!cmd.deadline_iso) cmd.deadline_iso = new Date(now.getTime() + 14 * 864e5).toISOString();
    return cmd;
  }
  const fresh = /\b(find|buy|get) me\b|\b(looking for|i need|i want an?|shopping for)\b/.test(t);
  if (!fresh && /\b(re-?\s?(try|negotiate|start)|(try|negotiate|haggle)( \w+){0,3} again|keep (negotiating|haggling|trying)|push (harder|them|for)|another (try|go|shot))\b/.test(t)) { cmd.intent = "mission"; cmd.mission_change = "retry"; return cmd; }
  if (!fresh && /\b(raise|increase|lower|change|set|bump|make)\b.*\b(limit|budget)\b/.test(t)) { cmd.intent = "mission"; cmd.mission_change = "set_limit"; cmd.max_cents ??= money(t.match(/\$?\d[\d,.]*k?/)?.[0] ?? ""); return cmd; }
  if (/^(the |my |that |this )?([\w'"-]+ ){0,5}mission\W*$/.test(t)) { cmd.intent = "mission"; cmd.mission_change = "look"; return cmd; }
  const up = t.match(/upgrade (?:my )?(.+?)(?: to (?:an? |the )?(.+?))?(?: for| under| with| no more| less| at|$)/);
  if (/\bupgrade\b/.test(t) && up) {
    cmd.intent = "upgrade";
    set("product", up[1]);
    set("target_product", up[2] ?? up[1]);
    if (!up[2]) cmd.target_product = cmd.target_product_key ? CATALOG_BY_KEY[cmd.target_product_key]?.title ?? up[1] : up[1];
    return cmd;
  }
  const tr = t.match(/(?:trade|swap) (?:my )?(.+?) for (?:an? |the )?(.+?)(?: and| with| plus|$)/);
  if (tr) { cmd.intent = "trade"; set("product", tr[1]); set("target_product", strip(tr[2])); return cmd; }
  const sell = t.match(/\b(?:sell|list|get rid of)\b (?:my |our |this |an? |the )?(?:old |used )?(.+)/);
  if (sell) { cmd.intent = "sell"; set("product", strip(sell[1]) || sell[1]); return cmd; }
  const buy = t.match(/\b(?:find|buy|get|looking for|look for|want|need|search for|shop for|source)\b (?:me |us )?(?:an? |the |some |good )?(.+)/);
  if (buy) { cmd.intent = "buy"; set("product", strip(buy[1]) || buy[1]); return cmd; }
  if (/\b(status|what'?s happening|update|progress|how('s| is) (it|my agent) going|what are you (doing|working on))\b/.test(t)) { cmd.intent = "status"; return cmd; }
  if (/\b(help|what can you do)\b/.test(t)) { cmd.intent = "help"; return cmd; }
  // Bare product mention → treat as a buy request.
  const id = identifyProduct(t);
  if (id) { cmd.intent = "buy"; cmd.product = id.product.title; cmd.product_key = id.product.key; cmd.category = id.product.category; }
  return cmd;
}

/** An amount the AI read, but only if those digits are really in what the person wrote. */
export function typed(text: string, cents: number | null): number | null {
  if (!cents || cents <= 0) return null;
  for (const m of text.replace(/(\d),(?=\d{3})/g, "$1").matchAll(/(\d+(?:\.\d+)?)\s?(k\b)?/gi)) if (Math.round(Number(m[1]) * (m[2] ? 1000 : 1) * 100) === cents) return cents;
  return null;
}

/** LLM interpretation when available, validated and merged with deterministic parsing. */
export interface ChatContext { missions: { title: string; kind: string; status: string; limit: string | null }[]; recent: { role: string; content: string }[] }
export async function interpret(text: string, userId: string, ctx: ChatContext = { missions: [], recent: [] }): Promise<Command> {
  const rules = interpretRules(text);
  const r = await structured({
    purpose: "interpret.command", tier: "routine",
    system: `Convert a user's instruction to their personal commerce agent into a structured marketplace operation. Today is ${new Date().toISOString().slice(0, 10)}. Amounts in cents. Known catalog keys: ${CATALOG.map((c) => c.key).join(", ")}. Use null when unknown. Never invent budgets. Use intent valuation when they ask what something they own is worth.`,
    content: [{ type: "text", text: [
      `Their missions:\n${ctx.missions.map((m, i) => `${i + 1}. ${m.title} (${m.kind}, ${m.status.toLowerCase()}${m.limit ? `, limit ${m.limit}` : ""})`).join("\n") || "(none)"}`,
      ctx.recent.length ? `Conversation so far, oldest first:\n${ctx.recent.map((r) => `${r.role === "user" ? "User" : "Agent"}: ${r.content.slice(0, 300)}`).join("\n")}` : "",
      `Their new message, the only one to act on:\n${text}`].filter(Boolean).join("\n\n") }], schema: Command, maxTokens: 1200,
  }, { userId });
  if (!r.ok) return rules;
  return reconcile(text, r.data, rules);
}

/** A date the AI gave, if it is one and hasn't passed. */
const ahead = (iso: string | null) => { const t = iso ? Date.parse(iso) : NaN; return t > Date.now() ? new Date(t).toISOString() : null; };
/** Specs rule listings out, so the AI's only count when they're ones listings have and the person typed the number. */
const stated = (text: string, specs: Command["required_specs"]) => Object.fromEntries(Object.entries(specs).map(([k, v]) => [k, Number(v)] as const).filter(([k, v]) => ["ram_gb", "storage_gb", "size_in"].includes(k) && v > 0 && new RegExp(`(?<![\\d.])${String(v).replace(".", "\\.")}(?![\\d.]*\\d)`).test(text)));

/** Models word things their own way, so nothing they answer reaches the database without being checked against what exists. */
export function reconcile(text: string, ai: Command, rules: Command): Command {
  // "A macbook air" isn't an M4 until someone says so. A model number nobody typed would narrow the search behind their back.
  const guess = ai.product_key && ai.product_key !== rules.product_key ? CATALOG_BY_KEY[ai.product_key] : undefined;
  const numbers = guess?.title.toLowerCase().match(/[a-z]*\d+[a-z]*/g) ?? [], typedText = text.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (numbers.length && !numbers.some((x) => typedText.includes(x))) ai = { ...ai, product_key: rules.product_key, product: rules.product ?? ai.product };
  const known = ai.product_key ? CATALOG_BY_KEY[ai.product_key] : undefined;
  // These words can only be about something that exists, so a new search never comes out of them.
  const existing = rules.intent === "mission" && ai.intent !== "status";
  // "Find me one for $750" is a new request. Whoever has one already gets asked, rather than having its limit changed.
  if (rules.intent === "buy" && ai.intent === "mission" && ai.mission_change !== "retry") ai = { ...ai, intent: "buy", mission_change: null, product: ai.product ?? rules.product };
  return {
    ...ai,
    intent: existing ? "mission" : ai.intent, mission_change: existing ? (ai.intent === "mission" && ai.mission_change) || rules.mission_change : ai.mission_change,
    category: known?.category ?? rules.category ?? (ai.category && CATEGORY_BY_SLUG[ai.category] ? ai.category : guessCategory(`${ai.product ?? ""} ${ai.category ?? ""}`)),
    required_specs: { ...stated(text, ai.required_specs), ...rules.required_specs },
    radius_miles: rules.radius_miles ?? (ai.radius_miles && ai.radius_miles > 0 ? Math.min(3000, Math.round(ai.radius_miles)) : null),
    // Deterministic money/date parsing wins when present (models occasionally mis-scale cents).
    product_key: ai.product_key && CATALOG_BY_KEY[ai.product_key] ? ai.product_key : rules.product_key,
    target_product_key: ai.target_product_key && CATALOG_BY_KEY[ai.target_product_key] ? ai.target_product_key : rules.target_product_key,
    // A limit has to be a number the person typed. If it isn't, it's left out and they're asked.
    max_cents: rules.max_cents ?? typed(text, ai.max_cents), min_cents: rules.min_cents ?? typed(text, ai.min_cents),
    deadline_iso: rules.deadline_iso ?? ahead(ai.deadline_iso), pause_until_iso: rules.pause_until_iso ?? ahead(ai.pause_until_iso),
  };
}

export const conditionFromText = (s: string): Condition | null => detectCondition(s);
