import { route } from "@/lib/server/http";
import { requestVerification } from "@/lib/domain/trust";

export const POST = route({ rate: [5, 3600] }, async ({ userId }) => { await requestVerification(userId); return { ok: true }; });
