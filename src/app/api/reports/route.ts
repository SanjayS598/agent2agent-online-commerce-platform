import { z } from "zod";
import { route, zText } from "@/lib/server/http";
import { reportListing } from "@/lib/domain/trust";

export const POST = route({ rate: [10, 3600], body: z.object({ listingId: z.string().uuid(), kind: z.enum(["stolen", "counterfeit", "prohibited", "misleading", "harassment", "other"]), details: zText(2000).min(10, "Tell us a little more"), serial: zText(60).nullish() }) },
  async ({ userId, body }) => reportListing(userId, body));
