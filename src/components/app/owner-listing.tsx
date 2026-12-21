"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Button, Field, MoneyInput, Switch } from "@/components/ui";

export function OwnerListingControls({ id, status, priceCents, minCents, autoSell }: { id: string; status: string; priceCents: number; minCents: number; autoSell: boolean }) {
  const router = useRouter();
  const [price, setPrice] = useState<number | null>(priceCents);
  const [min, setMin] = useState<number | null>(minCents);
  const [auto, setAuto] = useState(autoSell);
  const [busy, setBusy] = useState<string | null>(null);
  const dirty = price !== priceCents || min !== minCents || auto !== autoSell;
  async function act(body: Record<string, unknown>, msg: string) {
    setBusy(String(body.action));
    try { await api(`/api/listings/${id}`, { method: "PATCH", body }); toast.success(msg); router.refresh(); } finally { setBusy(null); }
  }
  return (
    <div className="space-y-4 rounded-[16px] border border-line p-5">
      <p className="text-[15px] font-semibold">Your listing</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Asking price"><MoneyInput cents={price} onCents={setPrice} /></Field>
        <Field label="Your minimum" hint="Only your agent sees this"><MoneyInput cents={min} onCents={setMin} /></Field>
      </div>
      <Switch checked={auto} onCheckedChange={setAuto} label="Sell without asking me" description="Your agent may accept any deal at or above your minimum." />
      <div className="flex flex-wrap gap-2">
        {dirty && <Button size="sm" loading={busy === "update"} onClick={() => act({ action: "update", priceCents: price, minPriceCents: min, autoSell: auto }, "Listing updated")}>Save changes</Button>}
        {status === "active" && <Button size="sm" variant="secondary" loading={busy === "withdraw"} onClick={() => act({ action: "withdraw" }, "Listing withdrawn")}>Withdraw</Button>}
        {status === "withdrawn" && <Button size="sm" variant="secondary" loading={busy === "relist"} onClick={() => act({ action: "relist" }, "Listed again")}>List again</Button>}
        {status === "draft" && <Button size="sm" loading={busy === "publish"} onClick={() => act({ action: "publish" }, "Published")}>Publish</Button>}
      </div>
    </div>
  );
}
