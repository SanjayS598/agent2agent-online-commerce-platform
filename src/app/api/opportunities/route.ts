import { route } from "@/lib/server/http";
import { personalizedOpportunities } from "@/lib/domain/opportunities";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => ({ opportunities: await personalizedOpportunities(userId) }));
