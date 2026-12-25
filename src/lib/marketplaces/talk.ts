/**
 * One move at a time in a negotiation on another marketplace. Pure: the price comes from the same rules that
 * run talks on Amidly, and the other side's words are only ever read as an answer, never as instructions.
 */
import { usd } from "@/lib/money";
import { decide, enforceGuards, type PrivateLimits, type PublicState, type Side, type Strategy } from "@/lib/domain/negotiation/strategy";

export const MAX_ROUNDS = 8;
export type Reply = { kind: "price"; cents: number } | { kind: "yes" | "no" | "firm" | "gone" | "question" | "unclear" };
export type DraftAction = "offer" | "accept" | "end" | "answer";
export interface Draft { action: DraftAction; priceCents: number | null; text: string; /** Why, so the owner can be told. */ tactic?: string }
export interface TalkState { side: Side; askCents: number; round: number; myLast: number | null; theirLast: number | null; limits: PrivateLimits; strategy: Strategy }

const GONE = /\b((already|just) sold|sold (already|it|yesterday|today)|(it'?s|its|is) (sold|gone)|no longer (available|have)|not available|unavailable|pending pick ?up)\b/i;
const NO = /\b(no|nope|nah|not (going|taking|accepting|interested|possible)|can'?t|cannot|won'?t|too low|decline[ds]?|pass)\b/i;
const FIRM = /\b(firm|not negotiable|non.?negotiable|no offers|lowest|price is|full price|asking price)\b/i;
const YES = /\b(yes|yep|yeah|yup|sure|deal|ok|okay|works|accept(ed)?|sounds good|fine|it'?s yours|come get it|agreed)\b/i;

/** Dollar amounts that could be a price for this item. Times, sizes and phone numbers fall outside the range or the pattern. */
export function pricesIn(text: string, askCents: number) {
  const out: number[] = [];
  for (const m of text.matchAll(/(\$\s?)?(?<![\d.:/#-])(\d{1,3}(?:,\d{3})+|\d{1,6})(\.\d{2})?(\s?k\b)?(?![\d:/%]|\s?(?:am|pm|in\b|inch|gb|tb|mm|cm|mi\b|miles|min|hours?|days?|years?|months?|weeks?|st\b|nd\b|rd\b|th\b))/gi)) {
    const dollars = Number(m[2].replace(/,/g, "") + (m[3] ?? "")) * (m[4] ? 1000 : 1), cents = Math.round(dollars * 100);
    if (cents <= 0) continue;
    if (m[1] ? cents <= askCents * 3 : cents >= askCents * 0.25 && cents <= askCents * 1.5) out.push(cents);
  }
  return out;
}

export function readReply(text: string, s: Pick<TalkState, "askCents" | "myLast">): Reply {
  if (GONE.test(text)) return { kind: "gone" };
  const all = pricesIn(text, s.askCents), fresh = all.filter((c) => c !== s.myLast);
  if (fresh.length) return { kind: "price", cents: fresh[fresh.length - 1] };
  if (FIRM.test(text)) return { kind: "firm" };
  if (NO.test(text)) return { kind: "no" };
  if (/\?/.test(text)) return { kind: "question" };
  if (YES.test(text)) return { kind: "yes" };
  return { kind: "unclear" };
}

export interface Move { action: "offer" | "accept" | "end"; priceCents: number | null; tactic: string; theirLast: number | null }
/** The next price, held to the owner's limit. `null` when the reply needs words rather than a number. */
export function nextMove(s: TalkState, reply: Reply | null): Move | null {
  if (reply?.kind === "question" || reply?.kind === "unclear") return null;
  if (reply?.kind === "gone") return { action: "end", priceCents: null, tactic: "gone", theirLast: s.theirLast };
  if (reply?.kind === "yes" && s.myLast !== null) return { action: "accept", priceCents: s.myLast, tactic: "they_agreed", theirLast: s.myLast };
  // A buyer who's told no is still facing the last price they were given, which starts at the asking price.
  const standing = s.side === "buyer" ? s.theirLast ?? s.askCents : s.theirLast;
  const theirLast = reply?.kind === "price" ? reply.cents : reply?.kind === "firm" && s.side === "buyer" ? s.askCents : reply ? standing : s.theirLast;
  const pub: PublicState = { askCents: s.askCents, marketCents: null, round: s.round, maxRounds: MAX_ROUNDS, myLast: s.myLast, theirLast };
  // They've said they won't move. Take it if it's inside the limit, otherwise leave politely.
  if (reply?.kind === "firm" && theirLast !== null && s.side === "buyer") return theirLast <= s.limits.limitCents ? { action: "accept", priceCents: theirLast, tactic: "firm", theirLast } : { action: "end", priceCents: null, tactic: "firm", theirLast };
  let m = enforceGuards(s.side, s.limits, pub, decide(s.side, s.limits, pub, s.strategy));
  // Answering an offer with the asking price says nothing, and sites limit how many counters there are.
  if (s.side === "seller" && s.myLast === null && s.strategy !== "fixed" && m.action === "offer" && m.priceCents >= s.askCents) m = enforceGuards("seller", s.limits, pub, { ...m, priceCents: Math.min(s.askCents, s.limits.targetCents) });
  if (m.action === "accept") return { action: "accept", priceCents: m.priceCents, tactic: m.tactic, theirLast };
  if (m.action === "offer") {
    // Saying the same number twice after a no gets nowhere.
    if (reply && m.priceCents === s.myLast) return s.myLast === s.limits.limitCents || s.round >= MAX_ROUNDS - 2 ? { action: "end", priceCents: null, tactic: "no_further_movement", theirLast } : bump(s, theirLast);
    return { action: "offer", priceCents: m.priceCents, tactic: m.tactic, theirLast };
  }
  return { action: "end", priceCents: null, tactic: m.tactic, theirLast };
}
/** A third of the way to their price, or to the limit if that's closer. Takes their price rather than bidding past it. */
function bump(s: TalkState, theirLast: number | null): Move {
  const { limitCents } = s.limits, mine = s.myLast!, buyer = s.side === "buyer";
  const within = theirLast !== null && (buyer ? theirLast <= limitCents : theirLast >= limitCents), goal = within ? theirLast : limitCents;
  const step = Math.max(100, Math.round(Math.abs(goal - mine) / 3 / 100) * 100), cents = buyer ? Math.min(goal, mine + step) : Math.max(goal, mine - step);
  return within && cents === theirLast ? { action: "accept", priceCents: theirLast, tactic: "met_them", theirLast } : { action: "offer", priceCents: cents, tactic: "concede", theirLast };
}

/** Plain words for a move. Used as they are when no AI is connected, and whenever the AI's wording breaks a rule. */
export function wording(side: Side, m: Move, first: boolean): string {
  const p = m.priceCents ? usd(m.priceCents) : "";
  if (m.action === "accept") return side === "buyer" ? `${p} works for me. Let's do it.` : `Deal at ${p}.`;
  if (m.action === "end") return m.tactic === "gone" ? "Thanks for letting me know." : side === "buyer" ? "Thanks, but that's more than I want to spend. Good luck with the sale." : "Thanks for the offer, but I can't go that low.";
  if (first) return side === "buyer" ? `Hi, I'm interested in this. Would you take ${p}?` : `Thanks for the message. I could do ${p}.`;
  if (m.tactic === "final_offer") return side === "buyer" ? `The most I can do is ${p}. Let me know if that works.` : `The lowest I can go is ${p}.`;
  return side === "buyer" ? `Thanks for getting back to me. Could you do ${p}?` : `I can't do that, but I could do ${p}.`;
}

/** AI wording may only name the price being offered or one the other side already said. */
export function wordingOk(text: string, m: Move, askCents: number, theirs: number | null) {
  if (text.length < 4 || text.length > 400 || /https?:|<|>|\{|\}/.test(text)) return false;
  // Promises and excuses nobody made: the owner decides on pickup and timing, and limits aren't discussed.
  if (/\b(pick (it )?up|come get|today|tomorrow|tonight|this week(end)?|cash)\b|\b(can'?t|cannot|not able to|unable to|couldn'?t) (go|do|pay|spend|afford|accept)\b/i.test(text) && m.action !== "end") return false;
  const named = pricesIn(text, askCents);
  if (m.action === "end" ? named.length : !named.includes(m.priceCents!)) return false;
  return named.every((c) => c === m.priceCents || c === askCents || c === theirs);
}

/** What each site keeps, roughly and on the high side, so a seller's minimum still holds after its fees. In basis points. */
export const SITE_FEE_BPS: Record<string, number> = { ebay: 1500, mercari: 1300, poshmark: 2000, depop: 500, facebook: 0, offerup: 0, craigslist: 0, nextdoor: 0 };
/** Sites where sending an offer commits the buyer if the seller accepts. */
export const BINDING = new Set(["ebay", "reverb"]);
