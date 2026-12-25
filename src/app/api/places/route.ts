import { z } from "zod";
import { route } from "@/lib/server/http";
import { suggestPlaces } from "@/lib/places";

/** Towns and ZIPs matching what's typed so far. Answered from our own table, never a geocoding service. */
export const GET = route({ auth: "user", rate: [240, 60], body: z.object({ q: z.string().max(80) }) }, async ({ body }) => ({ places: suggestPlaces(body.q).map((p) => p.label) }));
