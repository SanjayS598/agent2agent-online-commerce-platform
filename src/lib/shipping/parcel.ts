import { CATEGORY_BY_SLUG } from "@/lib/catalog";

/** The packed box. Carriers charge by size as well as weight, so both decide the price. Pure, and safe in the browser. */
export interface Parcel { weightOz: number; lengthIn: number; widthIn: number; heightIn: number }
export type Box = [number, number, number];

const BOX: Record<string, Box> = {
  laptops: [16, 12, 4], phones: [8, 6, 3], tablets: [13, 10, 3], gaming: [20, 14, 8], monitors: [28, 20, 8], audio: [10, 8, 5], cameras: [10, 8, 6],
  furniture: [36, 24, 12], appliances: [18, 14, 12], bikes: [54, 30, 8], home: [14, 12, 8], other: [12, 10, 6],
};
export const defaultBox = (category: string): Box => BOX[category] ?? BOX.other;
export const defaultWeight = (category: string) => CATEGORY_BY_SLUG[category]?.defaultWeightOz ?? 48;
/** Where a listing keeps the box its seller measured. It isn't a feature of the item, so it's never shown as one. */
export const BOX_KEY = "ship_box";
export const boxText = (b: Box) => b.join("x");
function readBox(v: unknown): Box | null {
  const n = String(v ?? "").split("x").map(Number);
  return n.length === 3 && n.every((x) => Number.isFinite(x) && x > 0) ? (n as Box) : null;
}
export function parcelFor(l: { category: string; weight_oz?: number | null; specs?: Record<string, unknown> | null }): Parcel {
  const [lengthIn, widthIn, heightIn] = readBox(l.specs?.[BOX_KEY]) ?? defaultBox(l.category);
  return { weightOz: l.weight_oz ?? defaultWeight(l.category), lengthIn, widthIn, heightIn };
}
/** The most UPS and FedEx take as a normal parcel. Beyond this it's freight, which has to be a pickup. */
export function tooBig(p: Parcel) {
  const [l, w, h] = [p.lengthIn, p.widthIn, p.heightIn].sort((a, b) => b - a);
  return p.weightOz > 2400 || l > 108 || l + 2 * (w + h) > 165;
}
