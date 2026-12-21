import { route } from "@/lib/server/http";
import { revokeApiKey } from "@/lib/domain/account";

export const DELETE = route({}, async ({ userId, params }) => { await revokeApiKey(userId, params.id); return { ok: true }; });
