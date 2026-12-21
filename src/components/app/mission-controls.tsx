"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Button, Textarea } from "@/components/ui";

export function MissionControls({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState("");
  const open = !["COMPLETED", "EXPIRED", "CANCELED", "FAILED"].includes(status);
  async function act(body: Record<string, unknown>, msg: string) {
    setBusy(String(body.action));
    try { await api(`/api/missions/${id}`, { method: "PATCH", body }); toast.success(msg); if (body.action === "instruct") setText(""); router.refresh(); } finally { setBusy(null); }
  }
  if (!open) return null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {status === "PAUSED" ? <Button size="sm" loading={busy === "resume"} onClick={() => act({ action: "resume" }, "Mission resumed")}>Resume</Button>
          : <Button size="sm" variant="secondary" loading={busy === "pause"} onClick={() => act({ action: "pause" }, "Paused. Open negotiations are on hold.")}>Pause</Button>}
        <Button size="sm" variant="ghost" className="text-bad" loading={busy === "cancel"} onClick={() => { if (confirm("Cancel this mission? Open negotiations will be withdrawn.")) act({ action: "cancel" }, "Mission canceled"); }}>Cancel mission</Button>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) act({ action: "instruct", instruction: text.trim() }, "Your agent has the new instructions"); }} className="space-y-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} className="min-h-20" placeholder="New instructions, for example: only the 1TB model, or pickup only after 6pm." aria-label="New instructions" />
        <Button size="sm" variant="secondary" type="submit" loading={busy === "instruct"} disabled={!text.trim()}>Send to your agent</Button>
      </form>
    </div>
  );
}
