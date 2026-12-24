/** Turns what we know about someone into a short list of things to look for. Pure, so it can be tested. */
export interface Want { text: string; productKey: string | null; maxCents: number | null; why: string; budgeted?: boolean }
interface Sources {
  missions: { title: string; productKey: string | null; budgetCents: number | null }[];
  searches: { query: string; productKey: string | null }[];
  wishlist: { title: string; productKey: string | null }[];
  liked: string[]; interests: string[]; categories: string[]; brands: string[];
  catalog: { key: string; title: string; category: string; brand: string }[];
  maxCents: number | null;
}
const tidy = (s: string) => s.replace(/^\s*(please\s+)?((find|get|buy)\s+(me\s+)?|(i\s+)?(want|need|am looking for|'?m looking for)\s+)?(an?\s+|some\s+)?/i, "").replace(/[.!?]+$/, "").trim();

const LOOKING = "Your agent is looking for this";
/** Strongest first: open missions, then searches, wishlist, stated tastes, and finally popular things in their categories. */
export function wantsFrom(s: Sources, limit = 4): Want[] {
  const title = new Map(s.catalog.map((p) => [p.key, p.title])), out: Want[] = [], seen = new Set<string>();
  const add = (text: string, productKey: string | null, why: string, maxCents: number | null = s.maxCents) => {
    const t = (productKey && title.get(productKey)) || tidy(text), k = productKey ?? t.toLowerCase();
    if (t.length < 3 || seen.has(k)) return;
    seen.add(k); out.push({ text: t, productKey, maxCents, why, ...(why === LOOKING ? { budgeted: true } : {}) });
  };
  for (const m of s.missions) add(m.title, m.productKey, LOOKING, m.budgetCents);
  for (const q of s.searches) add(q.query, q.productKey, "You searched for this");
  for (const w of s.wishlist) add(w.title, w.productKey, "On your wishlist");
  for (const k of s.liked) if (title.has(k)) add("", k, "You liked this");
  for (const i of s.interests.flatMap((x) => x.split(/[,;\n]| and /))) add(i, null, "You said you're into this");
  if (out.length < limit) {
    const mine = s.catalog.filter((p) => s.categories.includes(p.category));
    const picks = [...mine.filter((p) => s.brands.some((b) => b.toLowerCase() === p.brand.toLowerCase())), ...mine];
    // One per category first, so a single category doesn't fill the list.
    for (const c of s.categories) { const p = picks.find((x) => x.category === c); if (p) add("", p.key, "From a category you follow"); }
    for (const p of picks) { if (out.length >= limit) break; add("", p.key, "From a category you follow"); }
  }
  return out.slice(0, limit);
}
