import { z } from "zod";
import { notFound, route, zMoneyCents, zText } from "@/lib/server/http";
import { finished, hear, ownTalk, raiseLimit, sendEbay, sent, stopTalk } from "@/lib/domain/outside";

/** Turns in a talk on another marketplace. Only the member themselves: sending there is their act. */
export const POST = route({
  auth: "user", rate: [80, 300], idempotent: true,
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("sent"), text: zText(1000) }),
    z.object({ action: z.literal("heard"), text: zText(2000).min(1), priceCents: zMoneyCents.nullish() }),
    z.object({ action: z.literal("raise"), maxTotalCents: zMoneyCents }),
    z.object({ action: z.literal("send_ebay") }),
    z.object({ action: z.literal("finished") }),
    z.object({ action: z.literal("stop") }),
  ]),
}, async ({ userId, params, body }) => {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) throw notFound("Conversation");
  const t = await ownTalk(userId, params.id);
  switch (body.action) {
    case "sent": await sent(t, body.text); break;
    case "heard": await hear(t, body.text, body.priceCents ? { kind: "price", cents: body.priceCents } : undefined); break;
    case "raise": await raiseLimit(t, body.maxTotalCents); break;
    case "send_ebay": await sendEbay(t); break;
    case "finished": await finished(t); break;
    case "stop": await stopTalk(t); break;
  }
  return { ok: true };
});
