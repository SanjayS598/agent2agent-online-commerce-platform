"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Button, Dialog, Field, Input, Switch, Textarea } from "@/components/ui";

function useAdmin() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(body: Record<string, unknown>, msg: string, key = String(body.action)) {
    setBusy(key);
    try { await api("/api/admin", { body }); toast.success(msg); router.refresh(); return true; } catch { return false; } finally { setBusy(null); }
  }
  return { busy, act };
}

export function DisputeActions({ id, status }: { id: string; status: string }) {
  const { busy, act } = useAdmin();
  const [open, setOpen] = useState<null | "resolved_buyer" | "resolved_seller">(null);
  const [text, setText] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      {status === "open" && <Button size="sm" variant="secondary" loading={busy === "review_dispute"} onClick={() => act({ action: "review_dispute", disputeId: id }, "Marked under review")}>Take it</Button>}
      <Button size="sm" variant="bid" onClick={() => setOpen("resolved_buyer")}>Refund buyer</Button>
      <Button size="sm" variant="secondary" onClick={() => setOpen("resolved_seller")}>Release to seller</Button>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open === "resolved_buyer" ? "Refund the buyer" : "Release payment to the seller"} description="Both parties see this explanation.">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "resolve_dispute", disputeId: id, outcome: open, resolution: text }, "Dispute resolved")) { setOpen(null); setText(""); } }}>
          <Field label="Resolution"><Textarea value={text} onChange={(e) => setText(e.target.value)} minLength={10} required /></Field>
          <Button type="submit" className="w-full" loading={busy === "resolve_dispute"}>Resolve</Button>
        </form>
      </Dialog>
    </div>
  );
}

export function ListingModeration({ id, flagged }: { id: string; flagged: boolean }) {
  const { busy, act } = useAdmin();
  if (flagged) return <Button size="sm" variant="secondary" loading={busy === "restore_listing"} onClick={() => act({ action: "restore_listing", listingId: id }, "Restored")}>Restore</Button>;
  return <Button size="sm" variant="ghost" className="text-bad" loading={busy === "takedown_listing"} onClick={() => { const reason = prompt("Reason for takedown"); if (reason && reason.length >= 3) act({ action: "takedown_listing", listingId: id, reason }, "Taken down"); }}>Take down</Button>;
}

export function UserModeration({ id, suspended }: { id: string; suspended: boolean }) {
  const { busy, act } = useAdmin();
  if (suspended) return <Button size="sm" variant="secondary" loading={busy === "unsuspend_user"} onClick={() => act({ action: "unsuspend_user", userId: id }, "Reinstated")}>Reinstate</Button>;
  return <Button size="sm" variant="ghost" className="text-bad" loading={busy === "suspend_user"} onClick={() => { const reason = prompt("Reason for suspension"); if (reason && reason.length >= 3) act({ action: "suspend_user", userId: id, reason }, "Suspended. Their agent is stopped."); }}>Suspend</Button>;
}

export function Flags({ flags }: { flags: { key: string; enabled: boolean; description: string }[] }) {
  const { act } = useAdmin();
  return <div className="divide-y divide-line border-y border-line">{flags.map((f) => <Switch key={f.key} checked={f.enabled} onCheckedChange={(v) => act({ action: "set_flag", key: f.key, enabled: v }, `${f.key} ${v ? "on" : "off"}`)} label={f.key} description={f.description} />)}</div>;
}

export function Terms({ terms }: { terms: { id: string; term: string; reason: string }[] }) {
  const { busy, act } = useAdmin();
  const [term, setTerm] = useState(""); const [reason, setReason] = useState("");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">{terms.map((t) => <button key={t.id} title={t.reason} onClick={() => act({ action: "remove_term", id: t.id }, `Removed “${t.term}”`)} className="h-8 rounded-full bg-surface px-3 text-[13px] hover:bg-bad-soft hover:text-bad">{t.term}</button>)}</div>
      <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "add_term", term, reason }, "Term blocked")) { setTerm(""); setReason(""); } }}>
        <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Term" className="w-40" required minLength={2} />
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why it's prohibited" className="min-w-[200px] flex-1" required minLength={3} />
        <Button type="submit" variant="secondary" loading={busy === "add_term"}>Block</Button>
      </form>
    </div>
  );
}

const ROLES = [
  { v: "user", label: "Member", hint: "Buys and sells. No staff access." },
  { v: "support", label: "Support", hint: "Disputes, returns and listing review." },
  { v: "admin", label: "Admin", hint: "Everything, including users, roles and platform controls." },
] as const;

/** Role picker for one user. Server enforces: admins only, never your own role, and an admin stays an admin. */
export function RoleControl({ id, role, self }: { id: string; role: string; self: boolean }) {
  const { busy, act } = useAdmin();
  const [pending, setPending] = useState<string | null>(null);
  const target = ROLES.find((r) => r.v === pending);
  return (
    <div>
      <div role="radiogroup" aria-label="Role" className="inline-flex rounded-[12px] bg-surface p-1">
        {ROLES.map((r) => (
          <button key={r.v} type="button" role="radio" aria-checked={role === r.v} disabled={self || role === "admin" || busy === "set_role"} onClick={() => r.v !== role && setPending(r.v)}
            className={`rounded-[9px] px-3.5 py-1.5 text-[13.5px] transition-colors disabled:cursor-not-allowed ${role === r.v ? "bg-white font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"}`}>{r.label}</button>
        ))}
      </div>
      <p className="mt-2 text-[12.5px] text-muted">{self ? "You can't change your own role." : role === "admin" ? "Admins can't be demoted." : ROLES.find((r) => r.v === role)?.hint}</p>
      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)} title={`Make them ${target?.label.toLowerCase() === "member" ? "a member" : `${target?.label === "Admin" ? "an" : "a"} ${target?.label.toLowerCase()}`}?`} description={pending === "admin" ? "They'll control everything, including users, roles and platform settings. You can't undo this." : target?.hint}>
        <div className="flex gap-2">
          <Button className="flex-1" loading={busy === "set_role"} onClick={async () => { if (await act({ action: "set_role", userId: id, role: pending }, "Role updated")) setPending(null); }}>Change role</Button>
          <Button variant="secondary" onClick={() => setPending(null)}>Cancel</Button>
        </div>
      </Dialog>
    </div>
  );
}

export function SignOutUser({ id }: { id: string }) {
  const { busy, act } = useAdmin();
  return <Button size="sm" variant="secondary" loading={busy === "sign_out_user"} onClick={() => { if (confirm("End all of this person's sessions? They'll need to sign in again.")) act({ action: "sign_out_user", userId: id }, "Signed out everywhere"); }}>Sign out everywhere</Button>;
}

export function ReportActions({ id }: { id: string }) {
  const { busy, act } = useAdmin();
  const [open, setOpen] = useState<null | "actioned" | "dismissed">(null);
  const [text, setText] = useState("");
  return (
    <div className="flex gap-2">
      <Button size="sm" onClick={() => setOpen("actioned")}>Act on it</Button><Button size="sm" variant="secondary" onClick={() => setOpen("dismissed")}>Dismiss</Button>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open === "actioned" ? "Act on this report" : "Dismiss this report"} description={open === "actioned" ? "Closes the report as valid. The person who sent it is told you took action." : "The listing stays up. The person who sent it is told you found no problem."}>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "resolve_report", reportId: id, outcome: open, resolution: text }, "Report closed")) { setOpen(null); setText(""); } }}>
          <Field label="Staff note"><Textarea value={text} onChange={(e) => setText(e.target.value)} minLength={3} maxLength={500} required /></Field>
          <Button type="submit" className="w-full" loading={busy === "resolve_report"}>{open === "actioned" ? "Act on it" : "Dismiss"}</Button>
        </form>
      </Dialog>
    </div>
  );
}
export function RiskActions({ id }: { id: string }) {
  const { busy, act } = useAdmin();
  return <div className="flex gap-2"><Button size="sm" variant="secondary" loading={busy === "clear"} onClick={() => act({ action: "resolve_risk", id, outcome: "cleared" }, "Cleared", "clear")}>Looks fine</Button><Button size="sm" variant="ghost" className="text-bad" loading={busy === "confirm"} onClick={() => act({ action: "resolve_risk", id, outcome: "confirmed" }, "Marked as fraud risk", "confirm")}>It&apos;s a problem</Button></div>;
}
export function VerificationActions({ id }: { id: string }) {
  const { busy, act } = useAdmin();
  return <div className="flex gap-2"><Button size="sm" loading={busy === "yes"} onClick={() => act({ action: "decide_verification", userId: id, ok: true }, "Verified", "yes")}>Verify</Button><Button size="sm" variant="secondary" loading={busy === "no"} onClick={() => act({ action: "decide_verification", userId: id, ok: false }, "Declined", "no")}>Decline</Button></div>;
}
