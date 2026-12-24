"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { Flag, Heart } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";

export function SaveToWishlist({ listingId, saved }: { listingId: string; saved: string | null }) {
  const router = useRouter();
  const [id, setId] = useState(saved);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      if (id) { await api(`/api/wishlist/${id}`, { method: "PATCH", body: { action: "remove" } }); setId(null); toast("Removed from your wishlist"); }
      else { const r = await api<{ id: string }>("/api/wishlist", { body: { listingId } }); setId(r.id); toast.success("Saved. You'll hear about price drops."); }
      router.refresh();
    } catch { /* the toast says why */ } finally { setBusy(false); }
  }
  return (
    <Button variant="secondary" size="lg" onClick={toggle} disabled={busy} aria-pressed={!!id}>
      <motion.span key={id ? "on" : "off"} initial={{ scale: 0.3, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", bounce: 0.7, duration: 0.6 }}><Heart className={id ? "size-5 fill-ask text-ask" : "size-5"} strokeWidth={2.6} /></motion.span>{id ? "Watching" : "Watch it"}
    </Button>
  );
}

export function ReportListing({ listingId }: { listingId: string }) {
  const [open, setOpen] = useState(false), [kind, setKind] = useState("misleading"), [details, setDetails] = useState(""), [serial, setSerial] = useState(""), [busy, setBusy] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="group inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink-2 hover:text-ink"><Flag className="lean size-4" strokeWidth={2.4} />Report this listing</button>
      <Dialog open={open} onOpenChange={setOpen} title="Report this listing" description="A person on our trust team reviews every report. The seller isn't told who sent it.">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api("/api/reports", { body: { listingId, kind, details, serial: kind === "stolen" ? serial || null : null } }); toast.success("Report sent"); setOpen(false); setDetails(""); } catch { /* the toast says why */ } finally { setBusy(false); } }}>
          <Field label="What's wrong"><Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="misleading">Misleading or inaccurate</option><option value="stolen">I think it&apos;s stolen</option><option value="counterfeit">Counterfeit</option><option value="prohibited">Not allowed here</option><option value="harassment">Abusive content</option><option value="other">Something else</option></Select></Field>
          {kind === "stolen" && <Field label="Serial number" hint="If you know it. We block that serial while we check."><Input value={serial} onChange={(e) => setSerial(e.target.value)} maxLength={60} autoComplete="off" /></Field>}
          <Field label="Details"><Textarea value={details} onChange={(e) => setDetails(e.target.value)} minLength={10} maxLength={2000} required /></Field>
          <Button type="submit" className="w-full" loading={busy}>Send report</Button>
        </form>
      </Dialog>
    </>
  );
}
