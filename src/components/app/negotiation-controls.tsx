"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Button, Textarea } from "@/components/ui";

export function NegotiationControls({ id, paused, open }: { id: string; paused: boolean; open: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState("");
  async function act(body: Record<string, unknown>, msg: string) {
    setBusy(String(body.action));
    try { await api(`/api/negotiations/${id}`, { method: "PATCH", body }); toast.success(msg); if (body.action === "instruct") setText(""); router.refresh(); } finally { setBusy(null); }
  }
  if (!open) return null;
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) act({ action: "instruct", text: text.trim() }, "Your agent will use that from its next move"); }} className="space-y-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={600} className="min-h-20" placeholder="Tell your agent something: ask if the case is included, don't go above $350…" aria-label="Instructions for your agent" />
        <Button size="sm" type="submit" variant="secondary" loading={busy === "instruct"} disabled={!text.trim()}>Send to your agent</Button>
      </form>
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        {paused ? <Button size="sm" loading={busy === "resume"} onClick={() => act({ action: "resume" }, "Resumed")}>Resume</Button>
          : <Button size="sm" variant="secondary" loading={busy === "pause"} onClick={() => act({ action: "pause" }, "Paused. The other agent is told you need a moment.")}>Pause</Button>}
        <Button size="sm" variant="ghost" className="text-bad" loading={busy === "withdraw"} onClick={() => { if (confirm("Walk away from this negotiation?")) act({ action: "withdraw" }, "Withdrawn"); }}>Walk away</Button>
      </div>
    </div>
  );
}
