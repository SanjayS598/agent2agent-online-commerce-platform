import { z } from "zod";
import { bad, route } from "@/lib/server/http";
import { findPlace, pointOf } from "@/lib/places";
import { searchListings } from "@/lib/server/queries";
import { db } from "@/lib/supabase/admin";

export const GET = route({
  auth: "user_or_key", scope: "read",
  body: z.object({
    q: z.string().max(200).optional(), category: z.string().max(40).optional(), near: z.string().max(80).optional(), maxMiles: z.coerce.number().min(1).max(3000).optional(),
    minCents: z.coerce.number().int().min(0).optional(), maxCents: z.coerce.number().int().min(0).optional(), conditions: z.string().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(60).default(40), offset: z.coerce.number().int().min(0).max(2000).default(0),
  }),
}, async ({ userId, body }) => {
  const place = body.near?.trim() ? findPlace(body.near) : null;
  if (body.near?.trim() && !place) throw bad("We don't know that place. Try a ZIP, or a city and state.", "unknown_place");
  const { data: me } = place ? { data: null } : await db().from("profiles").select("lat, lng, city, region, postal_code").eq("id", userId).single();
  const at = place ? [place.lat, place.lng] : me ? pointOf(me) : null;
  const results = await searchListings({ ...body, lat: at?.[0], lng: at?.[1], conditions: body.conditions?.split(",").filter(Boolean) });
  return { results: results.map(({ seller_user_id: _s, ...r }) => ({ ...r, mine: _s === userId })) };
});
