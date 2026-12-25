"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { useStepUp } from "@/components/settings/step-up";
import { Button, Field, MoneyInput, Segmented, Textarea } from "@/components/ui";

type Auto = "default" | "scout" | "negotiate" | "autonomous";
export function MissionControls({ id, status, kind, budgetCents, autonomy, child }: { id: string; status: string; kind: string; budgetCents: number | null; autonomy: string | null; child: boolean }) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [max, setMax] = useState<number | null>(budgetCents);
  const [auto, setAuto] = useState<Auto>((autonomy as Auto) ?? "default");
  if (["COMPLETED", "EXPIRED", "CANCELED", "FAILED"].includes(status)) return <p className="text-[14.5px] text-ink-2">This mission is finished.</p>;
  async function act(body: Record<string, unknown>, msg: string, why?: string) {
    setBusy(String(body.action));
    try { await stepUp((password) => api(`/api/missions/${id}`, { method: "PATCH", quiet: true, body: { ...body, ...(password ? { password } : {}) } }), why); toast.success(msg); if (body.action === "instruct") setText(""); router.refresh(); return true; }
    catch (e) { if ((e as { code?: string }).code !== "canceled") toast.error((e as Error).message); return false; } finally { setBusy(null); }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {status === "PAUSED" ? <Button size="sm" loading={busy === "resume"} onClick={() => act({ action: "resume" }, "Mission resumed")}>Resume</Button>
          : <Button size="sm" variant="secondary" loading={busy === "pause"} onClick={() => act({ action: "pause" }, "Paused. Open negotiations are on hold.")}>Pause</Button>}
        <Button size="sm" variant="ghost" className="text-bad" loading={busy === "cancel"} onClick={() => { if (confirm("Cancel this mission? Open negotiations end.")) void act({ action: "cancel" }, "Mission canceled"); }}>Cancel mission</Button>
      </div>
      {kind === "buy" && !child && <div className="flex items-end gap-2"><Field label="Your limit, all-in" className="flex-1"><MoneyInput cents={max} onCents={setMax} /></Field>{max !== budgetCents && <Button loading={busy === "budget"} disabled={!max} onClick={() => act({ action: "budget", maxTotalCents: max }, `Your limit is now ${usd(max)}`, "You're raising what this mission can spend.")}>Save</Button>}</div>}
      {kind === "buy" && <Field label="What your agent may do without asking"><Segmented<Auto> value={auto} onChange={async (v) => { const was = auto; setAuto(v); if (!(await act({ action: "autonomy", autonomy: v === "default" ? null : v }, "Updated for this mission", "This mission would act more independently than your usual setting."))) setAuto(was); }} options={[{ value: "default", label: "My usual" }, { value: "scout", label: "Scout" }, { value: "negotiate", label: "Negotiate" }, { value: "autonomous", label: "Buy" }]} /></Field>}
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) void act({ action: "instruct", instruction: text.trim() }, "Your agent has the new instructions"); }} className="space-y-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} className="min-h-20" placeholder="Tell your agent something new, like: only the 1TB model" aria-label="New instructions" />
        <Button size="sm" variant="secondary" type="submit" loading={busy === "instruct"} disabled={!text.trim()}>Send to your agent</Button>
      </form>
    </div>
  );
}

export function PlanControls({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const act = async (s: string, msg: string) => { try { await api(`/api/upgrade-plans/${id}`, { method: "PATCH", body: { status: s } }); toast.success(msg); router.refresh(); } catch { /* the toast says why */ } };
  return <span className="flex gap-1">{status === "paused" ? <Button size="sm" variant="ghost" onClick={() => act("active", "Watching again")}>Resume</Button> : <Button size="sm" variant="ghost" onClick={() => act("paused", "Paused")}>Pause</Button>}<Button size="sm" variant="ghost" className="text-bad" onClick={() => act("ended", "Stopped watching")}>Stop</Button></span>;
}
