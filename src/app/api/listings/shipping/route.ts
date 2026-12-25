import { z } from "zod";
import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { typicalShipping } from "@/lib/domain/shipping";
import { tooBig } from "@/lib/shipping/parcel";

const inch = z.number().min(1).max(108);
/** What shipping a box usually costs, while someone is still writing the listing. */
export const POST = route({ auth: "user", rate: [60, 60], body: z.object({ weightOz: z.number().int().min(1).max(2400), box: z.tuple([inch, inch, inch]), valueCents: z.number().int().min(0).max(100_000_000).default(0) }) }, async ({ userId, body }) => {
  const [lengthIn, widthIn, heightIn] = body.box, parcel = { weightOz: body.weightOz, lengthIn, widthIn, heightIn };
  if (tooBig(parcel)) return { tooBig: true, cents: null };
  const { data: me } = await db().from("profiles").select("postal_code").eq("id", userId).single();
  return { tooBig: false, cents: await typicalShipping(me?.postal_code ?? null, parcel, body.valueCents) };
});
