import { z } from "zod";
import { route } from "@/lib/server/http";
import { completeAuthentication } from "@/lib/domain/transactions";

/** Sandbox stand-in for the card issuer's 3-D Secure challenge (buyer only). */
export const POST = route({ rate: [20, 60], body: z.object({ outcome: z.enum(["approve", "fail"]) }) }, async ({ userId, params, body }) => {
  await completeAuthentication(params.id, userId, body.outcome);
  return { ok: true };
});
