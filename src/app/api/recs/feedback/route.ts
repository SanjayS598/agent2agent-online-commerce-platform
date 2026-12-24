import { z } from "zod";
import { route } from "@/lib/server/http";
import { recordSignal } from "@/lib/recs/engine";

/** Feedback from the "Picked for you" feed. Dismissed items never come back and pull similar items down. */
export const POST = route({ rate: [120, 60], body: z.object({ listingId: z.string().uuid(), action: z.enum(["click", "dismiss", "save"]) }) }, async ({ userId, body }) => {
  await recordSignal(userId, body.action, { listingId: body.listingId });
  return { ok: true };
});
