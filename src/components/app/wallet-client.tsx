"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, Landmark, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button, Chip, Dialog } from "@/components/ui";

type PM = { id: string; brand: string | null; last4: string | null; exp_month: number | null; exp_year: number | null; is_default: boolean; test_behavior: string | null; provider: string };
const BEHAVIORS = [
  { v: "success", label: "Always approves", body: "Payments go straight through.", card: "4242" },
  { v: "requires_auth", label: "Asks to verify", body: "Your bank asks you to confirm each payment.", card: "3155" },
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
          <div key={m.id} className={cn("relative overflow-hidden rounded-[16px] p-5", m.is_default ? "bg-ink text-white" : "border border-line")}>
            <div className="flex items-start justify-between"><CreditCard className="size-5" />{m.is_default && <span className="text-[12px] text-white/60">Default</span>}</div>
            <p className="num wide mt-8 text-[20px] font-semibold tracking-wide">•••• {m.last4}</p>
            <div className={cn("mt-1 flex items-center justify-between text-[12.5px]", m.is_default ? "text-white/60" : "text-muted")}>
              <span>{m.brand ? m.brand[0].toUpperCase() + m.brand.slice(1) : "Card"}{m.test_behavior ? `, ${BEHAVIORS.find((b) => b.v === m.test_behavior)?.label.toLowerCase()}` : ""}</span>
              <span className="num">{String(m.exp_month).padStart(2, "0")}/{String(m.exp_year).slice(-2)}</span>
            </div>
            <div className="mt-4 flex gap-1.5">
              {!m.is_default && <Button size="sm" variant="secondary" loading={busy === m.id + "make_default"} onClick={() => patch(m.id, "make_default")}>Make default</Button>}
              <Button size="sm" variant="ghost" className={m.is_default ? "text-white/70 hover:bg-white/10 hover:text-white" : ""} loading={busy === m.id + "remove"} onClick={() => patch(m.id, "remove")}>Remove</Button>
            </div>
          </div>
        ))}
        <button onClick={() => setOpen(true)} className="grid min-h-[168px] place-items-center rounded-[16px] border border-dashed border-line-2 text-[14px] font-medium text-muted transition-colors hover:border-ink hover:text-ink">
          <span className="flex items-center gap-2"><Plus className="size-4" />Add a card</span>
        </button>
      </div>
      <Dialog open={open} onOpenChange={setOpen} title="Add a test card" description="This is a sandbox. Choose how the card behaves so you can see every path your agent handles. No real card or money is involved.">
        <div className="space-y-2" role="radiogroup">
          {BEHAVIORS.map((b) => (
            <button key={b.v} role="radio" aria-checked={behavior === b.v} onClick={() => setBehavior(b.v)} className={cn("flex w-full items-center gap-4 rounded-[12px] border px-4 py-3 text-left transition-colors", behavior === b.v ? "border-ink ring-1 ring-ink" : "border-line hover:border-line-2")}>
              <span className="num w-14 text-[13px] text-muted">•{b.card}</span>
              <span className="flex-1"><span className="block text-[14.5px] font-medium">{b.label}</span><span className="text-[12.5px] text-muted">{b.body}</span></span>
            </button>
          ))}
        </div>
        <Button className="mt-5 w-full" onClick={add} loading={busy === "add"}>Add card</Button>
      </Dialog>
    </div>
  );
}

export function PayoutSetup({ account }: { account: { bank_name: string | null; last4: string | null; status: string } | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function connect() { setBusy(true); try { const r = await api<{ url?: string }>("/api/wallet/payouts", { body: { kind: "sandbox" } }); if (r.url) location.href = r.url; else { toast.success("Payout account connected"); router.refresh(); } } finally { setBusy(false); } }
  if (account) return (
    <div className="flex items-center gap-4 rounded-[16px] border border-line p-5">
      <Landmark className="size-5" />
      <div className="flex-1"><p className="text-[15px] font-semibold">{account.bank_name}</p><p className="num text-[13px] text-muted">•••• {account.last4}</p></div>
      <Chip tone={account.status === "active" ? "good" : "warn"}>{account.status === "active" ? "Ready for payouts" : account.status}</Chip>
    </div>
  );
  return (
    <div className="rounded-[16px] border border-dashed border-line-2 p-5">
      <p className="text-[15px] font-semibold">Where should your earnings go?</p>
      <p className="mt-1 text-[13.5px] text-muted">Connect an account before your first sale. Payouts arrive two days after the buyer confirms.</p>
      <Button className="mt-4" onClick={connect} loading={busy}>Connect a sandbox bank</Button>
    </div>
  );
}
