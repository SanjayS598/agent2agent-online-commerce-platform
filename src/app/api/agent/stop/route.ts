import { z } from "zod";
import { route } from "@/lib/server/http";
import { emergencyStop } from "@/lib/domain/account";

/** Emergency stop — available to the user and (read-only-safe) external agents holding any key. Reducing authority never needs step-up. */
export const POST = route({ auth: "user_or_key", rate: [10, 60], body: z.object({ keepKeys: z.boolean().optional() }) }, async ({ userId, body }) => emergencyStop(userId, { revokeKeys: !body.keepKeys }));
