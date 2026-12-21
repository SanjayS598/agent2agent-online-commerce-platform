"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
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
  const quote = a.payload.quote as Quote | undefined;
  const questions = (a.payload.questions as { key: string; question: string }[] | undefined) ?? [];

  async function decide(decision: "approve" | "reject") {
    setBusy(decision);
    try {
      await api(`/api/approvals/${a.id}`, { body: { decision, answers: a.kind === "info_request" ? answers : undefined }, idempotencyKey: `${a.id}:${decision}` });
      toast.success(a.kind === "info_request" ? "Sent. Your agent is back in the negotiation." : decision === "approve" ? "Approved. Your agent is completing the deal." : "Declined");
      setGone(true); router.refresh();
    } catch { setBusy(null); }
  }
  if (gone) return null;
  const k = KIND[a.kind] ?? { label: a.kind, tone: "neutral" as const };
  const minutesLeft = a.expires_at ? Math.max(0, Math.round((new Date(a.expires_at).getTime() - Date.now()) / 60000)) : null;

  return (
    <motion.div layout exit={{ opacity: 0, height: 0 }} className="rounded-[16px] border border-line bg-paper p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2"><Chip tone={k.tone}>{k.label}</Chip><span className="text-[12px] text-faint">{timeAgo(a.created_at)}</span></div>
          <p className="text-[15.5px] font-semibold leading-snug">{a.title}</p>
          <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-muted">{a.summary}</p>
        </div>
        {minutesLeft != null && minutesLeft < 600 && <span className="num shrink-0 text-[12px] font-medium text-warn">{minutesLeft < 60 ? `${minutesLeft}m left` : `${Math.round(minutesLeft / 60)}h left`}</span>}
      </div>

      {quote && (
        <dl className="num mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-[12px] bg-surface p-3.5 text-[13px] sm:grid-cols-4">
          <Row k="Price" v={usd(quote.priceCents)} />
          {a.kind === "purchase" ? <><Row k="Shipping" v={quote.shippingPaidBy === "seller" ? "Free" : usd(quote.shippingCents)} /><Row k="Tax" v={usd(quote.taxCents)} /><Row k="You pay" v={usd(quote.totalCents)} strong /></>
            : <><Row k="Platform fee" v={`−${usd(quote.platformFeeCents)}`} /><Row k="Shipping" v={quote.shippingPaidBy === "buyer" ? "Buyer pays" : `−${usd(quote.shippingCents)}`} /><Row k="You receive" v={usd(quote.sellerNetCents)} strong /></>}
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
          a.title.startsWith("Add a payment") ? <Button href="/wallet" size="sm">Add payment method</Button> : <Button href={`/sandbox/3ds/${a.transaction_id}`} size="sm">Verify payment</Button>
        ) : (
          <>
            <Button size="sm" variant={a.kind === "sale" ? "primary" : "bid"} onClick={() => decide("approve")} loading={busy === "approve"} disabled={!!busy}>
              {a.kind === "purchase" ? `Buy for ${quote ? usd(quote.totalCents) : ""}` : a.kind === "sale" ? `Sell for ${quote ? usd(quote.priceCents) : ""}` : a.kind === "info_request" ? "Send answers" : a.kind === "trade" ? "Accept trade" : "Approve"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => decide("reject")} loading={busy === "reject"} disabled={!!busy}>{a.kind === "info_request" ? "I don't know" : "Decline"}</Button>
          </>
        )}
        {a.negotiation_id && <Link href={`/negotiations/${a.negotiation_id}`} className="ml-auto text-[13px] font-medium text-muted hover:text-ink">See the negotiation</Link>}
      </div>
    </motion.div>
  );
}
function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div><dt className="text-[11.5px] text-muted">{k}</dt><dd className={strong ? "font-semibold" : ""}>{v}</dd></div>;
}
