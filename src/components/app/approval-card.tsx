"use client";
import { approvalKey } from "@/lib/idempotency";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { api, usd, timeAgo } from "@/lib/client/api";
import { Button, Chip, Input } from "@/components/ui";

export type Approval = { id: string; kind: string; title: string; summary: string; payload: Record<string, unknown>; transaction_id: string | null; negotiation_id: string | null; expires_at: string | null; created_at: string };
type Quote = { priceCents: number; shippingCents: number; shippingPaidBy: string; taxCents: number; buyerFeeCents: number; platformFeeCents: number; totalCents: number; sellerNetCents: number };

const KIND: Record<string, { label: string; tone: "ask" | "bid" | "warn" | "neutral" }> = {
  purchase: { label: "Purchase", tone: "bid" }, sale: { label: "Sale", tone: "ask" }, info_request: { label: "Question", tone: "warn" },
  trade: { label: "Trade", tone: "bid" }, payment_authentication: { label: "Payment", tone: "warn" }, upgrade: { label: "Upgrade", tone: "bid" },
};

export function ApprovalCard({ a }: { a: Approval }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [gone, setGone] = useState(false);
  const [went, setWent] = useState<"approve" | "reject">("approve");
  const reason = typeof a.payload.reason === "string" ? a.payload.reason : null;
  const quote = a.payload.quote as Quote | undefined;
  const questions = (a.payload.questions as { key: string; question: string }[] | undefined) ?? [];

  async function decide(decision: "approve" | "reject") {
    setBusy(decision);
    try {
      await api(`/api/approvals/${a.id}`, { body: { decision, answers: a.kind === "info_request" ? answers : undefined }, idempotencyKey: approvalKey(a.id, decision) });
      toast.success(a.kind === "info_request" ? "Sent. Your agent is back in the negotiation." : decision === "approve" ? "Approved. Your agent is completing the deal." : "Declined");
      setWent(decision); setGone(true); router.refresh();
    } catch { setBusy(null); }
  }
  const k = KIND[a.kind] ?? { label: a.kind, tone: "neutral" as const };
  const minutesLeft = a.expires_at ? Math.max(0, Math.round((new Date(a.expires_at).getTime() - Date.now()) / 60000)) : null;

  return (
    <AnimatePresence>{!gone && <motion.div layout exit={{ x: went === "approve" ? 260 : -260, rotate: went === "approve" ? 5 : -5, opacity: 0, height: 0, marginBottom: 0, padding: 0 }} transition={{ type: "spring", bounce: 0.15, duration: 0.6 }} className="lock overflow-hidden rounded-[var(--radius-panel)] bg-surface p-5 sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2"><Chip tone={k.tone}>{k.label}</Chip><span className="text-[13px] text-ink-2">{timeAgo(a.created_at)}</span></div>
          <p className="wide text-[24px] font-bold leading-tight">{a.title}</p>
          <p className="mt-1 max-w-[60ch] text-[15px] leading-relaxed text-ink-2">{a.summary}</p>{reason && !a.summary.includes(reason) && <p className="mt-2 text-[14px] font-semibold text-warn">{reason}</p>}
        </div>
        {minutesLeft != null && minutesLeft < 600 && <span className="num shrink-0 text-[12px] font-medium text-warn">{minutesLeft < 60 ? `${minutesLeft}m left` : `${Math.round(minutesLeft / 60)}h left`}</span>}
      </div>

      {quote && (
        <dl className="num mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-[15px] sm:grid-cols-5">
          <Row k="Item price" v={usd(quote.priceCents)} />
          {a.kind === "purchase" ? <><Row k="Shipping" v={quote.shippingPaidBy === "seller" ? "Seller pays" : usd(quote.totalCents - quote.priceCents - quote.taxCents - quote.buyerFeeCents)} /><Row k="Sales tax" v={usd(quote.taxCents)} /><Row k="Platform fee" v={usd(quote.buyerFeeCents)} /><Row k="You pay" v={usd(quote.totalCents)} strong /></>
            : <><Row k="Platform fee" v={`−${usd(quote.platformFeeCents)}`} /><Row k="Shipping" v={quote.shippingPaidBy === "buyer" ? "Buyer pays" : `−${usd(quote.priceCents - quote.platformFeeCents - quote.sellerNetCents)}`} /><Row k="You receive" v={usd(quote.sellerNetCents)} strong /></>}
        </dl>
      )}

      {a.kind === "info_request" && questions.length > 0 && (
        <div className="mt-4 space-y-3">
          {questions.map((q) => (
            <label key={q.key} className="block">
              <span className="mb-1.5 block text-[13px] font-medium">{q.question}</span>
              <Input value={answers[q.key] ?? ""} onChange={(e) => setAnswers((s) => ({ ...s, [q.key]: e.target.value }))} placeholder="Your answer, or leave blank if unsure" />
            </label>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {a.kind === "payment_authentication" ? (
          a.title.startsWith("Add a payment") ? <Button href="/wallet" size="sm">Add payment method</Button> : <Button href={`/verify-payment/${a.transaction_id}`} size="sm">Verify payment</Button>
        ) : (
          <>
            <Button size="sm" variant={a.kind === "sale" ? "primary" : "bid"} onClick={() => decide("approve")} loading={busy === "approve"} disabled={!!busy}>
              {a.kind === "purchase" ? `Buy for ${quote ? usd(quote.totalCents) : ""}` : a.kind === "sale" ? `Sell for ${quote ? usd(quote.priceCents) : ""}` : a.kind === "info_request" ? "Send answers" : a.kind === "trade" ? "Accept trade" : "Approve"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => decide("reject")} loading={busy === "reject"} disabled={!!busy}>{a.kind === "info_request" ? "I don't know" : "Decline"}</Button>
          </>
        )}
        {a.negotiation_id && <Link href={`/negotiations/${a.negotiation_id}`} className="ml-auto text-[14px] font-bold"><span className="meet-line">See the negotiation</span></Link>}
      </div>
    </motion.div>}</AnimatePresence>
  );
}
function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div><dt className="text-[13px] text-ink-2">{k}</dt><dd className={strong ? "wide text-[21px] font-bold leading-tight" : "font-semibold"}>{v}</dd></div>;
}
