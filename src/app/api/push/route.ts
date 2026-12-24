import { z } from "zod";
import { route, bad } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { pushEnabled } from "@/lib/domain/delivery";

/** Only the browser vendors' own push services: the server later sends requests to whatever is stored here. */
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const okEndpoint = (v: string) => { try { const u = new URL(v); return u.protocol === "https:" && !u.port && HOSTS.some((h) => h.test(u.hostname)); } catch { return false; } };

export const GET = route({}, async () => ({ enabled: pushEnabled(), publicKey: pushEnabled() ? serverEnv.vapidPublicKey : null }));
export const POST = route({ rate: [20, 3600], body: z.object({ endpoint: z.string().max(1000).refine(okEndpoint, "Unsupported push service"), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }) }, async ({ userId, body }) => {
  if (!pushEnabled()) throw bad("Push notifications aren't available yet.");
  await db().from("push_subscriptions").upsert({ user_id: userId, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth }, { onConflict: "endpoint" });
  return { ok: true };
});
export const DELETE = route({ body: z.object({ endpoint: z.string().max(1000) }) }, async ({ userId, body }) => { await db().from("push_subscriptions").delete().eq("endpoint", body.endpoint).eq("user_id", userId); return { ok: true }; });
