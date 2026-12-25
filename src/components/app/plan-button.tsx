"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Button } from "@/components/ui";

export function PlanButton({ paid, trial, canceling }: { paid: boolean; trial: boolean; canceling: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function act(action: "start" | "cancel" | "keep") {
    setBusy(true);
    try { const r = await api<{ url?: string }>("/api/plan", { body: { action } }); if (r.url) { location.href = r.url; return; } toast.success(action === "start" ? "Pro is on" : action === "cancel" ? "Pro will end after this period" : "Pro will keep renewing"); router.refresh(); }
    catch { /* the toast says why */ } finally { setBusy(false); }
  }
  if (!paid) return <Button size="lg" loading={busy} onClick={() => act("start")}>{trial ? "Keep Pro after the trial" : "Get Pro"}</Button>;
  return canceling ? <Button size="lg" loading={busy} onClick={() => act("keep")}>Keep Pro</Button> : <Button variant="secondary" loading={busy} onClick={() => { if (confirm("Stop renewing Pro? You keep it until the period ends.")) void act("cancel"); }}>Cancel Pro</Button>;
}
