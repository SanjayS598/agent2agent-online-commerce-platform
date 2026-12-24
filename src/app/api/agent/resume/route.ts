import { route, forbidden } from "@/lib/server/http";
import { resumeAgent } from "@/lib/domain/account";

export const POST = route({ rate: [10, 60] }, async ({ userId, via }) => {
  if (via !== "session") throw forbidden();
  return resumeAgent(userId);
});
