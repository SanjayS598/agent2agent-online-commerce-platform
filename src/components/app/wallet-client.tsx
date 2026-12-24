"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { CreditCard, Landmark, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button, Chip, Dialog } from "@/components/ui";

type PM = { id: string; brand: string | null; last4: string | null; exp_month: number | null; exp_year: number | null; is_default: boolean; test_behavior: string | null; provider: string };
const BEHAVIORS = [
  { v: "success", label: "Always approves", body: "Payments go straight through.", card: "4242" },
  { v: "requires_auth", label: "Asks to verify", body: "Your bank asks you to confirm each payment.", card: "3184" },
  { v: "decline", label: "Gets declined", body: "See how your agent handles a failed payment.", card: "0002" },
  { v: "insufficient_funds", label: "Insufficient funds", body: "Declined for lack of funds.", card: "9995" },
] as const;

export function PaymentMethods({ methods }: { methods: PM[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [behavior, setBehavior] = useState<(typeof BEHAVIORS)[number]["v"]>("success");
  const [busy, setBusy] = useState<string | null>(null);
  async function add() { setBusy("add"); try { await api("/api/wallet/payment-methods", { body: { kind: "sandbox", behavior, makeDefault: true } }); toast.success("Card added"); setOpen(false); router.refresh(); } finally { setBusy(null); } }
  async function patch(id: string, action: "make_default" | "remove") { setBusy(id + action); try { await api("/api/wallet/payment-methods", { method: "PATCH", body: { id, action } }); toast.success(action === "remove" ? "Card removed" : "Default card updated"); router.refresh(); } finally { setBusy(null); } }
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        {methods.map((m) => (
          <div key={m.id} className={cn("relative overflow-hidden rounded-[26px] p-6 transition-transform duration-500 ease-[var(--ease-snap)] hover:-rotate-1 hover:scale-[1.02]", m.is_default ? "bg-ink text-white" : "bg-surface")}>
            <div className="flex items-start justify-between"><CreditCard className="size-7" strokeWidth={2.4} />{m.is_default && <span className="text-[14px] font-bold">Default</span>}</div>
            <p className="display num mt-9 text-[34px]">•••• {m.last4}</p>
            <div className={cn("mt-1 flex items-center justify-between text-[14px]", m.is_default ? "text-white/80" : "text-ink-2")}>
              <span>{m.brand ? m.brand[0].toUpperCase() + m.brand.slice(1) : "Card"}{m.test_behavior ? `, ${BEHAVIORS.find((b) => b.v === m.test_behavior)?.label.toLowerCase()}` : ""}</span>
              <span className="num">{String(m.exp_month).padStart(2, "0")}/{String(m.exp_year).slice(-2)}</span>
            </div>
            <div className="mt-4 flex gap-1.5">
              {!m.is_default && <Button size="sm" variant="secondary" loading={busy === m.id + "make_default"} onClick={() => patch(m.id, "make_default")}>Make default</Button>}
              <Button size="sm" variant="ghost" className={m.is_default ? "text-white hover:bg-white/15 hover:text-white" : ""} loading={busy === m.id + "remove"} onClick={() => patch(m.id, "remove")}>Remove</Button>
            </div>
          </div>
        ))}
        <button onClick={() => setOpen(true)} className="grid group min-h-[190px] place-items-center rounded-[26px] border-[3px] border-dashed border-line-2 text-[17px] font-bold transition-colors hover:border-ink hover:text-ink">
          <span className="flex items-center gap-2"><Plus className="size-6 transition-transform duration-500 ease-[var(--ease-snap)] group-hover:rotate-180" strokeWidth={3} />Add a card</span>
        </button>
      </div>
      <Dialog open={open} onOpenChange={setOpen} title="Add a test card" description="This is a sandbox. Choose how the card behaves so you can see every path your agent handles. No real card or money is involved.">
        <div className="space-y-2" role="radiogroup">
          {BEHAVIORS.map((b) => (
            <button key={b.v} role="radio" aria-checked={behavior === b.v} onClick={() => setBehavior(b.v)} className={cn("flex w-full items-center gap-4 rounded-[14px] border-2 px-4 py-3 text-left transition-colors", behavior === b.v ? "border-ink" : "border-line hover:border-line-2")}>
              <span className="num w-14 text-[13px] text-muted">•{b.card}</span>
              <span className="flex-1"><span className="block text-[15px] font-bold">{b.label}</span><span className="text-[12.5px] text-muted">{b.body}</span></span>
            </button>
          ))}
        </div>
        <Button className="mt-5 w-full" onClick={add} loading={busy === "add"}>Add card</Button>
      </Dialog>
    </div>
  );
}

export type Account = { id: string; bank_name: string | null; last4: string | null; status: string; is_default: boolean };
export function PayoutSetup({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function connect() { setBusy("add"); try { const r = await api<{ url?: string }>("/api/wallet/payouts", { body: { kind: "sandbox" } }); if (r.url) location.href = r.url; else { toast.success("Payout account connected"); router.refresh(); } } catch { /* the toast says why */ } finally { setBusy(null); } }
  async function patch(id: string, action: "make_default" | "remove") { setBusy(id + action); try { await api("/api/wallet/payouts", { method: "PATCH", body: { id, action } }); toast.success(action === "remove" ? "Bank account removed" : "Payouts go here now"); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(null); } }
  return (
    <div className="snap space-y-2">
      {accounts.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-4 rounded-[22px] bg-surface p-5">
          <Landmark className="size-7" strokeWidth={2.4} />
          <div className="min-w-0 flex-1"><p className="text-[17px] font-bold">{a.bank_name}</p><p className="num text-[14px] text-ink-2">Ending {a.last4}{a.is_default ? ", your payouts go here" : ""}</p></div>
          {a.status !== "active" && <Chip tone="warn">{a.status === "pending" ? "Finish setup" : a.status}</Chip>}
          {!a.is_default && a.status === "active" && <Button size="sm" variant="secondary" loading={busy === a.id + "make_default"} onClick={() => patch(a.id, "make_default")}>Use this one</Button>}
          <Button size="sm" variant="ghost" loading={busy === a.id + "remove"} onClick={() => { if (confirm("Remove this bank account?")) void patch(a.id, "remove"); }}>Remove</Button>
        </div>
      ))}
      {!accounts.length && <p className="max-w-[54ch] pb-2 text-[15px] leading-relaxed text-ink-2">Connect an account before your first sale. Payouts leave two days after the buyer confirms.</p>}
      <Button variant={accounts.length ? "secondary" : "primary"} onClick={connect} loading={busy === "add"}>{accounts.length ? "Add another bank" : "Connect a bank account"}</Button>
    </div>
  );
}

/** One bar per limit: what's used fills from the left, and the room left closes in from the right. */
export function LimitBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const reduce = useReducedMotion();
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="grid items-center gap-x-5 gap-y-2 sm:grid-cols-[150px_1fr_190px]">
      <p className="text-[16px] font-bold">{label}</p>
      <div className="flex h-7 gap-1 overflow-hidden" role="img" aria-label={`${usd(used)} of ${usd(limit)} used`}>
        <motion.span className={cn("h-full rounded-[8px]", pct > 85 ? "bg-warn" : "bg-bid")} initial={reduce ? false : { width: "0%" }} whileInView={{ width: `${pct}%` }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 70, damping: 16 }} />
        <motion.span className="h-full flex-1 origin-right rounded-[8px] bg-line" initial={reduce ? false : { scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 70, damping: 16 }} />
      </div>
      <p className="num text-[15px] sm:text-right"><b className="wide text-[19px]">{usd(used)}</b> <span className="text-ink-2">of {usd(limit)}</span></p>
    </div>
  );
}
