import type { Condition } from "@/lib/catalog";

export type PostingStatus = "publishing" | "live" | "take_down" | "paused" | "removed" | "sold";
/**
 * What to do with a posting elsewhere, given where the item stands here.
 * An item can only be sold once, so the moment it's in a deal here it has to come down everywhere else.
 */
export function nextStep(listing: { status: string; flagged?: boolean }, p: { status: PostingStatus; automatic: boolean }): "take_down" | "ask_take_down" | "close" | "offer_back" | "still_live" | null {
  const forSale = listing.status === "active" && !listing.flagged;
  if (p.status === "live") return forSale ? null : p.automatic ? "take_down" : "ask_take_down";
  if (p.status === "paused") return forSale ? "offer_back" : listing.status === "reserved" ? null : "close";
  if (p.status === "take_down") return forSale ? "still_live" : p.automatic ? "take_down" : null;
  return null;
}

/** eBay's numeric conditions and the names its inventory API uses for them. */
export const EBAY_CONDITION: Record<string, string> = {
  "1000": "NEW", "1500": "NEW_OTHER", "1750": "NEW_WITH_DEFECTS", "2750": "LIKE_NEW", "2990": "PRE_OWNED_EXCELLENT", "3000": "USED_EXCELLENT",
  "3010": "PRE_OWNED_FAIR", "4000": "USED_VERY_GOOD", "5000": "USED_GOOD", "6000": "USED_ACCEPTABLE", "7000": "FOR_PARTS_OR_NOT_WORKING",
};
const CLOSEST: Record<Condition, string[]> = {
  new: ["1000", "1500"], like_new: ["2750", "2990", "3000", "4000"], good: ["5000", "3000", "4000"], fair: ["6000", "3010", "3000", "5000"], poor: ["7000", "6000", "3010"],
};
/** Suggests a condition from the ones a category allows. Never suggests a better grade when nothing close exists: the seller picks. */
export const suggestCondition = (c: Condition, allowed: string[]) => CLOSEST[c].find((id) => allowed.includes(id)) ?? null;

/** eBay item codes are letters and numbers only, 50 at most. */
export const ebaySku = (listingId: string) => listingId.replace(/-/g, "");
