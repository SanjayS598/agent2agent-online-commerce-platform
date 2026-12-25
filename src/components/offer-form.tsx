"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { Button, Field, Input, MoneyInput } from "@/components/ui";

/**
 * One price from someone who followed a seller's link. Signing up happens in between, so the price waits in this
 * browser: it's private, and a web address would leave it in history and logs.
 */
export function OfferForm({ listingId, title, seller, askCents, who }: { listingId: string; title: string; seller: string; askCents: number; who: "guest" | "new" | "member" | "seller" }) {
  const router = useRouter(), key = `offer:${listingId}`;
  const [max, setMax] = useState<number | null>(null), [zip, setZip] = useState(""), [city, setCity] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { try { const n = Number(localStorage.getItem(key)); if (n > 0) setMax(n); } catch { /* private window */ } }, [key]);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!max) return;
    setBusy(true);
    if (who === "guest") {
      try { localStorage.setItem(key, String(max)); } catch { /* they type it again */ }
      return router.push(`/signup?next=${encodeURIComponent(`/offer/${listingId}`)}`);
    }
    try {
      if (who === "new") await api("/api/onboarding/quick", { body: { postalCode: zip, city } });
      const r = await api<{ negotiationId: string }>("/api/negotiations", { body: { listingId, maxTotalCents: max } });
      try { localStorage.removeItem(key); } catch { /* fine */ }
      // Pages fetched before their account was ready hold a redirect to setup, so a new member needs a full load.
      if (who === "new") return window.location.assign(`/negotiations/${r.negotiationId}`);
      toast.success("Your agent is on it");
      router.push(`/negotiations/${r.negotiationId}`);
    } catch { setBusy(false); if (who === "new") router.refresh(); }
  }
  const under = max ? askCents - max : 0;
  return (
    <form onSubmit={go} className="lock space-y-4 rounded-[var(--radius-panel)] border-2 border-ink bg-paper p-5 sm:p-6">
      <div><h2 className="wide text-[24px] font-bold leading-tight">{who === "new" ? "Last step" : "Name your price"}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Your agent haggles with {seller}&apos;s agent for {title}, and tries to pay less than this. You approve the final price before you buy.</p></div>
      <Field label="The most you'd pay" hint={`All in, with any shipping and tax. ${seller} never sees this.`}><MoneyInput cents={max} onCents={setMax} required placeholder={String(Math.round(askCents / 100))} className="text-[18px]" /></Field>
      <AnimatePresence>{under > 0 && <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="num overflow-hidden text-[14px] font-semibold text-bid">{usd(under)} under the asking price{under > askCents * 0.4 ? ". That's a long way off, so it may not work out." : "."}</motion.p>}</AnimatePresence>
      {who === "new" && <div><div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3"><Field label="Your city"><Input value={city} onChange={(e) => setCity(e.target.value)} required minLength={2} maxLength={80} autoComplete="address-level2" /></Field><Field label="ZIP"><Input value={zip} onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))} required pattern="\d{5}" inputMode="numeric" autoComplete="postal-code" className="num" /></Field></div><p className="mt-1.5 text-[13px] text-ink-2">For delivery and tax. Other people only see your city and state.</p></div>}
      <Button type="submit" variant="bid" size="lg" className="w-full" loading={busy} disabled={who === "seller" || !max || (who === "new" && (zip.length < 5 || city.trim().length < 2))}>{who === "guest" ? "Make my offer" : "Send my agent"}</Button>
      {who === "guest" && <p className="text-[13.5px] text-ink-2">Free for buyers. Next you make an account, so your agent can act for you.</p>}
    </form>
  );
}
