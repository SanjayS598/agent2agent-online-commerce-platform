import { z } from "zod";
import { route } from "@/lib/server/http";
import { searchListings } from "@/lib/server/queries";
import { db } from "@/lib/supabase/admin";

export const GET = route({
  auth: "user_or_key", scope: "read",
  body: z.object({
    q: z.string().max(200).optional(), category: z.string().max(40).optional(), maxMiles: z.coerce.number().min(1).max(3000).optional(),
    minCents: z.coerce.number().int().min(0).optional(), maxCents: z.coerce.number().int().min(0).optional(), conditions: z.string().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(60).default(40), offset: z.coerce.number().int().min(0).max(2000).default(0),
  }),
}, async ({ userId, body }) => {
  const { data: me } = await db().from("profiles").select("lat, lng").eq("id", userId).single();
  const results = await searchListings({ ...body, lat: me?.lat, lng: me?.lng, conditions: body.conditions?.split(",").filter(Boolean) });
  return { results: results.map(({ seller_user_id: _s, ...r }) => ({ ...r, mine: _s === userId })) };
});
