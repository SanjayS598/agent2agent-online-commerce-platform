import { z } from "zod";
import { route, zText, notFound, forbidden, conflict } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { decideApproval, LIMIT_REASON } from "@/lib/domain/transactions";
import { decideTrade } from "@/lib/domain/trading";
import { answerQuestions } from "@/lib/domain/negotiation/engine";

const CODES: Record<string, string> = { already_decided: "This was already decided.", expired: "This approval expired, so the deal was released." };

export const POST = route({
  auth: "user_or_key", scope: "transact", idempotent: true,
  body: z.object({ decision: z.enum(["approve", "reject"]), answers: z.record(z.string().max(40), zText(300)).optional(), note: zText(500).optional() }),
}, async ({ userId, params, body, via }) => {
  const { data: a } = await db().from("approvals").select("id, user_id, kind, negotiation_id, status").eq("id", params.id).maybeSingle();
  if (!a || a.user_id !== userId) throw notFound("Approval");
  // Money-moving approvals are a human decision: external agents may read them but not grant them.
  if (via === "api_key" && body.decision === "approve" && ["purchase", "sale", "trade", "upgrade", "payment_authentication"].includes(a.kind)) throw forbidden("Approve purchases and sales in the app.");
  if (a.kind === "trade") return decideTrade(a.id, userId, body.decision === "approve");
  if (a.kind === "info_request" && body.decision === "approve" && a.negotiation_id) { await answerQuestions(a.negotiation_id, userId, body.answers ?? {}); return { ok: true }; }
  const r = await decideApproval(a.id, userId, body.decision, body.note ? { note: body.note } : undefined);
  if (!r.ok) {
    const code = r.code ?? "failed", limit = LIMIT_REASON[code];
    throw conflict(CODES[code] ?? (limit ? `The deal was released: it ${limit}.` : "That didn't work, so the deal was released."), code);
  }
  return r;
});
