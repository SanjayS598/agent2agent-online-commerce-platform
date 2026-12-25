"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { TrendingDown, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, usd } from "@/lib/client/api";
import { Button, Chip, Dialog, EmptyState, Field, Input, MoneyInput, Select } from "@/components/ui";
import { ItemImage } from "./item-image";

export interface Wish { id: string; title: string; listingId: string | null; listingStatus: string | null; image: string | null; targetCents: number | null; baselineCents: number | null; priceCents: number | null; valueCents: number | null; alert: string | null }

export function WishlistGrid({ items }: { items: Wish[] }) {
  const router = useRouter();
  const [add, setAdd] = useState(false), [title, setTitle] = useState(""), [target, setTarget] = useState<number | null>(null), [cond, setCond] = useState("good"), [busy, setBusy] = useState(false);
  const [conv, setConv] = useState<Wish | null>(null), [max, setMax] = useState<number | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const list = items.filter((i) => !gone.includes(i.id));
  async function remove(w: Wish) { setGone((g) => [...g, w.id]); try { await api(`/api/wishlist/${w.id}`, { method: "PATCH", body: { action: "remove" } }); router.refresh(); } catch { setGone((g) => g.filter((x) => x !== w.id)); } }
  return (
    <>
      <div className="mb-8"><Button onClick={() => setAdd(true)}>Watch for something</Button></div>
      {!list.length ? <EmptyState title="Nothing on your wishlist" body="Not ready to buy? Save things here. Your agent keeps an eye on prices and tells you when something fits." action={<Button variant="secondary" href="/marketplace">Browse the market</Button>} /> : (
        <ul className="snap space-y-1"><AnimatePresence>
          {list.map((w) => { const d = w.priceCents && w.baselineCents ? w.priceCents - w.baselineCents : 0; return (
            <motion.li layout key={w.id} exit={{ x: 120, opacity: 0, skewX: 8 }} className="group grid grid-cols-[72px_1fr_auto] items-center gap-x-5 gap-y-2 rounded-[14px] p-3 hover:bg-surface sm:grid-cols-[84px_minmax(0,1fr)_170px_auto]">
              <div className="aspect-square overflow-hidden rounded-[16px] bg-surface"><ItemImage src={w.image} title={w.title} /></div>
              <div className="min-w-0"><p className="truncate text-[17px] font-bold">{w.listingId && w.listingStatus === "active" ? <Link href={`/marketplace/${w.listingId}`}><span className="meet-line">{w.title}</span></Link> : w.title}</p><p className="mt-1 text-[13.5px] text-ink-2">{w.alert ?? (w.listingId ? (w.listingStatus === "active" ? "Watching this listing" : "That one is gone. Still watching for another.") : "Watching the whole market")}</p>{w.targetCents && <Chip tone="bid" className="num mt-2">Tell me under {usd(w.targetCents)}</Chip>}</div>
              <div className="num col-start-2 sm:col-start-3 sm:text-right"><p className="wide text-[20px] font-bold leading-tight">{w.priceCents ? usd(w.priceCents) : w.valueCents ? `About ${usd(w.valueCents)}` : ""}</p>{d !== 0 && <p className={`flex items-center gap-1 text-[13.5px] font-bold sm:justify-end ${d < 0 ? "text-good" : "text-ink-2"}`}>{d < 0 ? <TrendingDown className="size-4" strokeWidth={3} /> : <TrendingUp className="size-4" strokeWidth={3} />}{usd(Math.abs(d))} {d < 0 ? "less" : "more"} than when saved</p>}</div>
              <div className="col-start-2 flex items-center gap-1 sm:col-start-4"><Button size="sm" onClick={() => { setConv(w); setMax(w.targetCents ?? (w.priceCents ? Math.round(w.priceCents * 1.08) : w.valueCents)); }}>Go get it</Button><button onClick={() => remove(w)} aria-label={`Stop watching ${w.title}`} className="grid size-9 place-items-center rounded-full text-ink-2 transition-transform duration-300 hover:rotate-90 hover:text-ink"><X className="size-4" strokeWidth={3} /></button></div>
            </motion.li>); })}
        </AnimatePresence></ul>
      )}
      <Dialog open={add} onOpenChange={setAdd} title="Watch for something" description="Your agent tells you about new matches and price drops. Your agent won't negotiate until you ask for that.">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api("/api/wishlist", { body: { title, targetCents: target, minCondition: cond } }); toast.success("Watching for it"); setAdd(false); setTitle(""); setTarget(null); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(false); } }}>
          <Field label="What is it?"><Input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={120} placeholder="Sony WH-1000XM5" /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Tell me when it's under"><MoneyInput cents={target} onCents={setTarget} /></Field><Field label="Condition, at least"><Select value={cond} onChange={(e) => setCond(e.target.value)}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option></Select></Field></div>
          <Button type="submit" className="w-full" loading={busy}>Start watching</Button>
        </form>
      </Dialog>
      <Dialog open={!!conv} onOpenChange={(o) => !o && setConv(null)} title="Send your agent after it" description={conv?.title}>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (!conv || !max) return; setBusy(true); try { const r = await api<{ missionId: string }>(`/api/wishlist/${conv.id}`, { method: "PATCH", quiet: true, body: { action: "convert", maxTotalCents: max } }); toast.success("Mission started"); router.push(`/missions/${r.missionId}`); } catch (x) { setBusy(false); toast.error((x as Error).message, x instanceof ApiError && x.code === "mission_limit" ? { action: { label: "See Pro", onClick: () => router.push("/pro") } } : undefined); } }}>
          <Field label="The most you'd pay" hint="All-in: price, shipping and tax"><MoneyInput cents={max} onCents={setMax} required /></Field>
          <Button type="submit" className="w-full" loading={busy}>Start mission</Button>
        </form>
      </Dialog>
    </>
  );
}
