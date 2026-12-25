import { type Condition, guessCategory, identifyProduct } from "@/lib/catalog";

/**
 * Reads the listings a seller downloaded from another site. Runs in their browser, so the file stays with them.
 * Columns are found by name, because every site names and orders them differently.
 */
export interface ImportItem { title: string; description: string; priceCents: number | null; condition: Condition | null; category: string | null; brand: string | null; note: string | null }
export interface ImportResult { items: ImportItem[]; skipped: { title: string; why: string }[]; problem: string | null }
export const MAX_IMPORT = 200;

/** Splits CSV, honouring quotes, commas and line breaks inside them. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, ""), first = t.slice(0, 5000).replace(/"[^"]*"/g, "").split(/\r?\n/).find((l) => l.trim()) ?? "";
  const sep = ["\t", ";", ","].reduce((best, c) => (first.split(c).length > first.split(best).length ? c : best), ",");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const endRow = () => { row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; endRow(); }
    else cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

const name = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Best names first. */
const COLUMNS = {
  title: ["title", "item title", "listing title", "product title", "item name", "product name", "name", "item"],
  price: ["current price", "buy it now price", "asking price", "listing price", "sale price", "item price", "price", "start price", "variant price"],
  condition: ["condition", "item condition", "condition name", "condition id"],
  category: ["category", "category name", "ebay category 1 name", "primary category", "product category", "department", "type"],
  description: ["description", "item description", "product description", "details", "body html", "body"],
  brand: ["brand", "manufacturer", "vendor", "designer"],
  quantity: ["available quantity", "quantity available", "quantity", "qty", "stock"],
  format: ["format", "listing type", "listing format"], status: ["status", "listing status", "state"], currency: ["currency"],
} as const;
type Column = keyof typeof COLUMNS;

const TEXT: [RegExp, Condition][] = [
  [/parts|not working|poor|broken/, "poor"], [/open box|like new|almost new|new without|new with defects|refurb|renewed|mint|excellent|nwot/, "like_new"], [/^(brand )?new\b|\bnwt\b|sealed|^unused/, "new"],
  [/acceptable|fair|heavily|well worn/, "fair"], [/good|used|pre owned|lightly/, "good"],
];
const EBAY_ID: Record<string, Condition> = { "1000": "new", "1500": "like_new", "1750": "like_new", "2000": "like_new", "2010": "like_new", "2020": "like_new", "2030": "like_new", "2500": "good", "2750": "like_new", "2990": "like_new", "3000": "good", "3010": "fair", "4000": "good", "5000": "good", "6000": "fair", "7000": "poor" };
export function readCondition(s: string): Condition | null {
  const t = name(s);
  return EBAY_ID[t] ?? TEXT.find(([re]) => re.test(t))?.[1] ?? null;
}
/** "$1,234.50", "1234.5 USD" and "1.234,50" all mean the same. Null when it isn't clearly a price. */
export function readPrice(s: string): number | null {
  const m = /\d[\d.,]*/.exec(s.replace(/\s/g, ""))?.[0].replace(/[.,]$/, "");
  if (!m || /^\s*-/.test(s)) return null;
  const dec = /[.,](\d{1,2})$/.exec(m), whole = (dec ? m.slice(0, dec.index) : m).replace(/[.,]/g, "");
  const cents = Number(whole) * 100 + (dec ? Number(dec[1].padEnd(2, "0")) : 0);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
/** Listing descriptions are often web pages. Only the words are kept. */
export function plainText(s: string) {
  const t = /<[a-z!/]/i.test(s) ? s.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ") : s;
  return t.replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&(#39|apos);/gi, "'").replace(/&amp;/gi, "&").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
}

export function readListings(text: string): ImportResult {
  const rows = parseCsv(text), none = (problem: string): ImportResult => ({ items: [], skipped: [], problem });
  if (!rows.length) return none("That file is empty.");
  // Some exports put a few lines of information above the headings.
  let head = -1, at = {} as Partial<Record<Column, number>>;
  for (let r = 0; r < Math.min(rows.length, 12) && head < 0; r++) {
    const cells = rows[r].map(name), found: typeof at = {};
    for (const k of Object.keys(COLUMNS) as Column[]) { const hit = COLUMNS[k].map((n) => cells.indexOf(n)).find((i) => i >= 0); if (hit !== undefined) found[k] = hit; }
    if (found.title !== undefined && Object.keys(found).length > 1) { head = r; at = found; }
  }
  if (head < 0) return none("We couldn't find a column of titles in that file. It needs a heading row with at least Title and Price.");
  const items: ImportItem[] = [], skipped: ImportResult["skipped"] = [], seen = new Set<string>();
  for (const row of rows.slice(head + 1)) {
    const get = (k: Column) => (at[k] === undefined ? "" : (row[at[k]!] ?? "").trim());
    const title = plainText(get("title")).replace(/\s+/g, " ").slice(0, 120).trim(), qty = get("quantity") === "" ? null : Number(get("quantity").replace(/,/g, ""));
    if (!title) continue; // eBay lists each size or colour under its parent, without a title
    const price = readPrice(get("price")), key = `${title.toLowerCase()}|${price}`;
    const why = /auction/i.test(get("format")) ? "It's an auction" : /\b(sold|ended|inactive|deleted|completed|unsold|archived|draft)\b/i.test(get("status")) ? "It's no longer for sale" : qty === 0 ? "None left"
      : get("currency") && !/^(usd|us ?\$|\$|us dollars?)$/i.test(get("currency")) ? "It isn't priced in US dollars" : title.length < 3 ? "Its title is too short" : seen.has(key) ? "It's in the file twice" : items.length >= MAX_IMPORT ? `Only ${MAX_IMPORT} at a time` : null;
    if (why) { skipped.push({ title, why }); continue; }
    seen.add(key);
    const words = `${title} ${get("category")}`;
    items.push({ title, description: plainText(get("description")), priceCents: price, condition: readCondition(get("condition")), category: identifyProduct(title)?.product.category ?? guessCategory(title) ?? guessCategory(words), brand: get("brand").slice(0, 60) || null, note: qty && qty > 1 ? `You have ${qty}. Each listing here is for one.` : null });
  }
  return { items, skipped, problem: items.length || skipped.length ? null : "That file has headings but no listings under them." };
}

export const TEMPLATE = 'Title,Price,Condition,Category,Brand,Description\r\n"Herman Miller Aeron, size B",400,Good,Furniture,Herman Miller,"Used for two years. Small scuff on the left arm."\r\n';
