import { z } from "zod";
import { route } from "@/lib/server/http";
import { demandIntel } from "@/lib/server/queries";

export const GET = route({ auth: "user_or_key", scope: "read", body: z.object({ category: z.string().max(40).optional() }) }, async ({ body }) => ({ demand: await demandIntel({ category: body.category }) }));
