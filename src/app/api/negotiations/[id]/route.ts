import { z } from "zod";
import { route, zMoneyCents, zText, forbidden, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { addInstructions, answerQuestions, manualMove, setManual, setPaused, withdraw } from "@/lib/domain/negotiation/engine";

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId, params }) => {
  const { data: n } = await db().from("negotiations").select("id, status, status_reason, round, max_rounds, turn, last_buyer_cents, last_seller_cents, agreed_cents, delivery_method, buyer_user_id, seller_user_id, listing_id, buyer_paused, seller_paused, expires_at, created_at, updated_at").eq("id", params.id).maybeSingle();
  if (!n || (n.buyer_user_id !== userId && n.seller_user_id !== userId)) throw notFound("Negotiation");
  const { data: messages } = await db().from("negotiation_messages").select("id, side, type, body, terms, round, created_at").eq("negotiation_id", n.id).order("created_at");
  const side = n.buyer_user_id === userId ? "buyer" : "seller";
  const { buyer_user_id: _b, seller_user_id: _s, ...pub } = n;
  return { negotiation: { ...pub, side }, messages: messages ?? [] };
});

export const PATCH = route({
  auth: "user_or_key", scope: "negotiate",
  body: z.discriminatedUnion("action", [
    z.object({ action: z.enum(["pause", "resume", "withdraw"]) }),
    z.object({ action: z.literal("instruct"), text: zText(600).min(1) }),
    z.object({ action: z.literal("answer"), answers: z.record(z.string().max(40), zText(300)) }),
    z.object({ action: z.literal("manual"), on: z.boolean() }),
    z.object({ action: z.literal("move"), move: z.enum(["offer", "accept", "reject"]), priceCents: zMoneyCents.optional(), message: zText(400).optional() }),
  ]),
}, async ({ userId, params, body, via }) => {
  const id = params.id;
  switch (body.action) {
    case "pause": await setPaused(id, userId, true); break;
    case "resume": await setPaused(id, userId, false); break;
    case "withdraw": await withdraw(id, userId); break;
    case "instruct": await addInstructions(id, userId, body.text); break;
    case "answer": await answerQuestions(id, userId, body.answers); break;
    case "manual": if (via === "api_key") throw forbidden("Take over in the app."); await setManual(id, userId, body.on); break;
    case "move": if (via === "api_key") throw forbidden("External agents send instructions. Offers are made by the platform within your limits."); await manualMove(id, userId, body); break;
    default: throw notFound();
  }
  return { ok: true };
});
