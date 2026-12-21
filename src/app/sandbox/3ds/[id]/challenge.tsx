"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { api } from "@/lib/client/api";
import { Button } from "@/components/ui";

export function ThreeDS({ id, title, amount, pending }: { id: string; title: string; amount: string; pending: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function go(outcome: "approve" | "fail") { setBusy(outcome); try { await api(`/api/sandbox/3ds/${id}`, { body: { outcome } }); router.push(`/transactions/${id}`); router.refresh(); } finally { setBusy(null); } }
  return (
    <div className="grid min-h-dvh place-items-center bg-surface p-5">
      <div className="w-full max-w-[400px] rounded-[20px] border border-line bg-paper p-7 shadow-[0_24px_60px_-30px_rgba(0,0,0,.35)]">
        <div className="flex items-center gap-2 text-[13px] font-medium text-muted"><ShieldCheck className="size-4" />Sandbox bank verification</div>
        <h1 className="wide mt-5 text-[22px] font-semibold">Confirm this payment</h1>
        <dl className="num mt-5 space-y-2 rounded-[12px] bg-surface p-4 text-[14px]"><div className="flex justify-between"><dt className="text-muted">Merchant</dt><dd>Concordly</dd></div><div className="flex justify-between gap-6"><dt className="text-muted">For</dt><dd className="truncate">{title}</dd></div><div className="flex justify-between"><dt className="text-muted">Amount</dt><dd className="font-semibold">{amount}</dd></div></dl>
        {pending ? (
          <div className="mt-6 space-y-2"><Button className="w-full" size="lg" loading={busy === "approve"} disabled={!!busy} onClick={() => go("approve")}>Approve payment</Button><Button className="w-full" variant="ghost" loading={busy === "fail"} disabled={!!busy} onClick={() => go("fail")}>Fail verification</Button></div>
        ) : <p className="mt-6 text-[14px] text-muted">This payment doesn&apos;t need verification anymore.</p>}
        <p className="mt-5 text-[12px] leading-relaxed text-muted">In production this screen comes from your card&apos;s bank. Here you choose the outcome to see how your agent handles each.</p>
      </div>
    </div>
  );
}
