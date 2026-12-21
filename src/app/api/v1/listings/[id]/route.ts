import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { listingCardsByIds } from "@/lib/server/queries";
export { PATCH } from "../../../listings/[id]/route";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ params, userId }) => {
  const [card] = await listingCardsByIds([params.id]);
  if (!card || (card.status === "draft" && card.seller_user_id !== userId)) throw notFound("Listing");
  const { data: l } = await db().from("listings").select("description, specs, disclosures, faq, shipping_payer").eq("id", params.id).single();
  const { seller_user_id, ...pub } = card;
  return { listing: { ...pub, ...l, mine: seller_user_id === userId } };
});
