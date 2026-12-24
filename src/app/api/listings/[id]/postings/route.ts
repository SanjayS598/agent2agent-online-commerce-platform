import { z } from "zod";
import { bad, notFound, route, zText } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { MARKETPLACE, MARKETPLACE_IDS, postingUrl } from "@/lib/marketplaces/catalog";
import { ebaySellingEnabled, prepareEbay } from "@/lib/marketplaces/ebay";
import { EBAY_CONDITION, suggestCondition } from "@/lib/marketplaces/rules";
import { markSoldThere, matchPrice, postToEbay, putBack, takeDownPosting, trackPosting } from "@/lib/domain/postings";
import type { Listing } from "@/lib/domain/types";

const zSite = z.enum(MARKETPLACE_IDS);
/** Posting a listing on other marketplaces. Signed-in members only: agents and API keys can't publish anywhere else. */
export const POST = route({
  auth: "user", rate: [40, 300], idempotent: true,
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("track"), marketplace: zSite, url: z.string().max(600) }),
    z.object({ action: z.literal("take_down"), marketplace: zSite }),
    z.object({ action: z.literal("sold"), marketplace: zSite }),
    z.object({ action: z.literal("price"), marketplace: zSite }),
    z.object({ action: z.literal("ebay_prepare"), title: zText(80).min(3), categoryId: z.string().regex(/^\d{1,12}$/).optional() }),
    z.object({ action: z.literal("ebay_publish"), title: zText(80).min(3), categoryId: z.string().regex(/^\d{1,12}$/), conditionId: z.string().refine((c) => c in EBAY_CONDITION, "Pick a condition"), aspects: z.record(zText(65).min(1), z.array(zText(65).min(1)).min(1).max(30)), takeOffers: z.boolean().optional() }),
    z.object({ action: z.literal("ebay_put_back") }),
  ]),
}, async ({ userId, params, body }) => {
  const { data } = await db().from("listings").select("*").eq("id", params.id).maybeSingle();
  if (!data || data.seller_user_id !== userId) throw notFound("Listing");
  const l = data as Listing;
  if (body.action.startsWith("ebay_") && !ebaySellingEnabled()) throw bad("Listing on eBay isn't switched on yet.");
  switch (body.action) {
    case "track": {
      const url = postingUrl(body.marketplace, body.url);
      if (!url) throw bad(`That isn't a ${MARKETPLACE[body.marketplace].name} link. Copy it from the listing's page there.`);
      await trackPosting(l, body.marketplace, url);
      return { ok: true };
    }
    case "take_down": return takeDownPosting(l, body.marketplace);
    case "sold": await markSoldThere(l, body.marketplace); return { ok: true };
    case "price": await matchPrice(l, body.marketplace); return { ok: true };
    case "ebay_prepare": {
      const p = await prepareEbay(body);
      return { ...p, conditionId: suggestCondition(l.condition, p.conditions.map((c) => c.id)) };
    }
    case "ebay_publish": return postToEbay(l, body);
    case "ebay_put_back": return putBack(l);
  }
});
