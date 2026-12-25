import { z } from "zod";
import { route, zText, notFound, bad, conflict, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { answerPickup, approveReturn, bookCollection, cancelTransaction, confirmHandover, confirmReceipt, coverShipping, leaveReview, openDispute, proposePickup, refundReturn, requestReturn } from "@/lib/domain/transactions";

const MSG: Record<string, string> = {
  wrong_code: "That code doesn't match. Ask the buyer to read it from their transaction page.", not_pickup: "This isn't awaiting a pickup handover.",
  too_soon: "Choose a time at least 30 minutes from now.", no_proposal: "There's no new time to answer.",
  needs_card: "Add a card in your wallet first. When something isn't as described, the seller pays for shipping both ways.", costs_more: "Shipping costs more than this sale is worth. Agree on something else, or report a problem.",
  no_carrier: "No carrier could price this right now. Try again in a few minutes.", no_collection: "This carrier can't collect it for free. Drop it off at one of their locations.",
  not_delivered: "You can confirm once it's delivered.", not_eligible: "This transaction isn't eligible for that.", window_closed: "The 14-day return window has closed.",
  already_reviewed: "You've already reviewed this transaction.", not_completed: "Reviews open once the transaction completes.",
};
const fail = (code?: string) => { throw conflict(MSG[code ?? ""] ?? "That didn't work.", code ?? "failed"); };

export const POST = route({
  auth: "user_or_key", scope: "transact", idempotent: true,
  body: z.discriminatedUnion("action", [
    z.object({ action: z.literal("confirm_handover"), code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") }),
    z.object({ action: z.literal("confirm_receipt") }),
    z.object({ action: z.literal("propose_pickup"), at: z.string().datetime(), place: zText(160).optional() }),
    z.object({ action: z.literal("answer_pickup"), accept: z.boolean() }),
    z.object({ action: z.literal("cover_shipping") }),
    z.object({ action: z.literal("book_collection") }),
    z.object({ action: z.literal("cancel"), reason: zText(300).default("Canceled by participant") }),
    z.object({ action: z.literal("request_return"), reason: zText(200).min(3), details: zText(2000).optional() }),
    z.object({ action: z.literal("approve_return"), returnId: z.string().uuid() }),
    z.object({ action: z.literal("refund_return"), returnId: z.string().uuid() }),
    z.object({ action: z.literal("dispute"), reason: zText(200).min(3), details: zText(4000).min(10), evidence: z.array(z.object({ kind: z.enum(["text", "photo", "tracking"]), text: zText(1000).optional(), url: z.string().max(400).optional() })).max(10).default([]) }),
    z.object({ action: z.literal("review"), rating: z.number().int().min(1).max(5), accuracy: z.number().int().min(1).max(5).nullish(), comment: zText(1000).nullish() }),
  ]),
}, async ({ userId, params, body, via }) => {
  const { data: tx } = await db().from("transactions").select("id, buyer_user_id, seller_user_id, status").eq("id", params.id).maybeSingle();
  if (!tx || (tx.buyer_user_id !== userId && tx.seller_user_id !== userId)) throw notFound("Transaction");
  if (via === "api_key" && ["confirm_receipt", "dispute", "refund_return", "approve_return", "cover_shipping"].includes(body.action)) throw forbidden("Do this in the app.");
  switch (body.action) {
    case "confirm_handover": { const r = await confirmHandover(tx.id, userId, body.code); if (!r.ok) fail(r.code); return r; }
    case "confirm_receipt": { const r = await confirmReceipt(tx.id, userId); if (!r.ok) fail(r.code); return r; }
    case "propose_pickup": { const r = await proposePickup(tx.id, userId, body); if (!r.ok) fail(r.code); return r; }
    case "answer_pickup": { const r = await answerPickup(tx.id, userId, body.accept); if (!r.ok) fail(r.code); return r; }
    case "cancel": {
      if (!["PENDING_AUTHORIZATION", "PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"].includes(tx.status)) throw bad("Once paid, use a return or dispute instead of canceling.", "not_cancelable");
      if (!(await cancelTransaction(tx.id, body.reason))) throw conflict("The payment is already going through, so this can't be canceled right now. If it completes, you can ask for a return.", "payment_in_flight");
      return { ok: true };
    }
    case "request_return": { const r = await requestReturn(tx.id, userId, body.reason, body.details); if (!r.ok) fail(r.code); return r; }
    case "approve_return": { const r = await approveReturn(body.returnId, userId); if (!r.ok) fail(r.code); return r; }
    case "cover_shipping": { const r = await coverShipping(tx.id, userId); if (!r.ok) fail(r.code); return r; }
    case "book_collection": { const r = await bookCollection(tx.id, userId); if (!r.ok) fail(r.code); return r; }
    case "refund_return": { const r = await refundReturn(body.returnId, userId); if (!r.ok) fail(); return r; }
    case "dispute": {
      for (const e of body.evidence) if (e.url && !e.url.startsWith(`/api/media/${userId}/`)) throw bad("Evidence photos must be uploaded by you.");
      const r = await openDispute(tx.id, userId, body.reason, body.details, body.evidence); if (!r.ok) fail(r.code); return r;
    }
    case "review": { const r = await leaveReview(tx.id, userId, body); if (!r.ok) fail(r.code); return r; }
  }
});
