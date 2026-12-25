import "server-only";
import { db } from "@/lib/supabase/admin";
import { OPEN_NEGOTIATION } from "./states";
import type { Listing } from "./types";

/** Ends a listing and closes the talks around it. False if it's mid-deal or already gone. */
export async function withdrawListing(l: Pick<Listing, "id" | "item_id" | "mission_id">, why = "Seller withdrew the listing") {
  const { data } = await db().from("listings").update({ status: "withdrawn" }).eq("id", l.id).in("status", ["active", "draft"]).select("id");
  if (!data?.length) return false;
  await db().from("negotiations").update({ status: "WITHDRAWN", status_reason: why }).eq("listing_id", l.id).in("status", OPEN_NEGOTIATION);
  if (l.mission_id) await db().from("missions").update({ status: "PAUSED" }).eq("id", l.mission_id).in("status", ["ACTIVE", "NEGOTIATING"]);
  await db().from("inventory_items").update({ visibility: "private" }).eq("id", l.item_id);
  return true;
}
