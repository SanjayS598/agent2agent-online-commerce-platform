"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, Download, ExternalLink } from "lucide-react";
import { api, usd } from "@/lib/client/api";
import { MARKETPLACE, MARKETPLACES, fitTitle, listingText, type MarketplaceId } from "@/lib/marketplaces/catalog";
import { Button, Dialog, Field, H2, Input, Select, Switch, Textarea } from "@/components/ui";
import { MarketplaceTile } from "./marketplace-tile";

export interface PostingView { marketplace: MarketplaceId; status: string; automatic: boolean; url: string | null; price_cents: number; last_error: string | null; offer_id: string | null }
export interface ElsewhereItem { id: string; title: string; description: string; accessories: string[]; defects: string[]; priceCents: number; status: string; photos: string[]; brand: string | null; model: string | null; specs: Record<string, string | number> }

/** Where else this item is for sale, and what needs doing about it. */
export function Elsewhere({ item, postings, sites, ebayConnected }: { item: ElsewhereItem; postings: PostingView[]; sites: MarketplaceId[]; ebayConnected: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<MarketplaceId | null>(null), [wrote, setWrote] = useState<MarketplaceId | null>(null), [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const by = new Map(postings.map((p) => [p.marketplace, p])), live = item.status === "active";
  const rows = MARKETPLACES.filter((m) => sites.includes(m.id) || ["live", "take_down", "paused", "publishing"].includes(by.get(m.id)?.status ?? ""));
  async function act(id: MarketplaceId, body: Record<string, unknown>, msg: string) {
    setBusy(`${id}:${body.action}`);
    try { await api(`/api/listings/${item.id}/postings`, { body: { marketplace: id, ...body } }); toast.success(msg); setOpen(null); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(null); }
  }
  async function handOver(e: React.FormEvent) {
    e.preventDefault(); setBusy("wrote");
    try { const r = await api<{ href: string }>("/api/outside", { body: { side: "seller", listingId: item.id, marketplace: wrote, message } }); router.push(r.href); } catch { setBusy(null); }
  }
  return (
    <section id="elsewhere" className="scroll-mt-24">
      <H2 href="/connections" link="Choose marketplaces">Sell it elsewhere too</H2>
      {!rows.length ? <p className="rounded-[var(--radius-panel)] border border-line p-5 text-[14.5px] text-ink-2">Pick the marketplaces you use, like eBay or Facebook, and post this item there from here. <Link href="/connections" className="font-bold text-ink underline underline-offset-2">Choose marketplaces</Link></p> : (
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-panel)] border border-line bg-paper">
          {rows.map((m) => {
            const p = by.get(m.id), up = p?.status === "live", b = (a: string) => busy === `${m.id}:${a}`;
            const stale = up && p.price_cents !== item.priceCents, auto = !!p?.automatic;
            return (
              <li key={m.id} className={`px-4 py-3.5 sm:px-5 ${p?.status === "take_down" ? "bg-ask-soft" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <MarketplaceTile id={m.id} className={up ? "border-bid bg-bid text-white" : ""} />
                  <div className="min-w-[150px] flex-1">
                    <p className="text-[15px] font-bold leading-tight">{m.name}</p>
                    <p className="mt-0.5 text-[13.5px] text-ink-2">{up ? <>For sale at <span className="num">{usd(p.price_cents)}</span>{auto ? ". Your agent answers offers." : ""}</> : p?.status === "take_down" ? "Take it down there, so it can't sell twice." : p?.status === "paused" ? "Down while it's in a deal here." : p?.status === "publishing" ? "Posting now." : p?.status === "sold" ? "Sold there." : m.goodFor}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(up || p?.status === "take_down") && p?.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border-2 border-line-2 bg-paper px-3.5 text-[13.5px] font-semibold hover:border-ink">Open<ExternalLink className="size-3.5" strokeWidth={2.4} /></a>}
                    {up && !auto && <Button size="sm" variant="secondary" loading={b("sold")} onClick={() => { if (confirm(`Did it sell on ${m.name}? This takes it off Amidly.`)) void act(m.id, { action: "sold" }, "Marked as sold there"); }}>It sold there</Button>}
                    {up && !auto && live && <Button size="sm" onClick={() => setWrote(m.id)}>A buyer wrote</Button>}
                    {(up || p?.status === "take_down") && <Button size="sm" variant={p?.status === "take_down" ? "primary" : "ghost"} loading={b("take_down")} onClick={() => act(m.id, { action: "take_down" }, auto ? `Taken off ${m.name}` : "Got it")}>{auto ? "Take down" : "I removed it"}</Button>}
                    {!["live", "take_down", "paused", "publishing"].includes(p?.status ?? "") && live && (m.id === "ebay" && ebayConnected && p?.status === "removed" && p.offer_id
                      ? <Button size="sm" loading={b("ebay_put_back")} onClick={() => act("ebay", { action: "ebay_put_back" }, "Back on eBay")}>Put it back</Button>
                      : <Button size="sm" onClick={() => setOpen(m.id)}>Post</Button>)}
                  </div>
                </div>
                {stale && live && <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13.5px] font-medium">You&apos;re asking {usd(item.priceCents)} here now.<Button size="sm" variant="secondary" loading={b("price")} onClick={() => act(m.id, { action: "price" }, "Prices match")}>{auto ? "Use that price there" : "I changed it there too"}</Button></p>}
                {p?.last_error && p.status !== "sold" && <p className="mt-2 text-[13.5px] font-medium text-bad">{p.last_error}</p>}
              </li>);
          })}
        </ul>)}
      {!live && rows.length > 0 && !postings.some((p) => p.status === "live" || p.status === "take_down") && <p className="mt-3 text-[13.5px] text-ink-2">You can post it elsewhere while it&apos;s for sale here.</p>}
      <Dialog open={!!wrote} onOpenChange={(o) => !o && setWrote(null)} title={wrote ? `Let your agent answer on ${MARKETPLACE[wrote].name}` : ""} description="Paste what the buyer wrote. Your agent works out the price and writes the reply, and never goes under your minimum. You send it there.">
        <form onSubmit={handOver} className="space-y-4"><Field label="Their message"><Textarea required value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} placeholder="Would you take $80?" className="min-h-24" /></Field><Button type="submit" className="w-full" loading={busy === "wrote"}>Write my reply</Button></form>
      </Dialog>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open ? `Post on ${MARKETPLACE[open].name}` : ""} wide>
        {open && (open === "ebay" && ebayConnected
          ? <EbayForm item={item} busy={busy === "ebay:ebay_publish"} onPost={(b) => act("ebay", { action: "ebay_publish", ...b }, "It's on eBay")} />
          : <Assist item={item} site={open} busy={busy === `${open}:track`} onDone={(url) => act(open, { action: "track", url }, "Saved. We'll tell you when to take it down.")} />)}
      </Dialog>
    </section>
  );
}

function CopyRow({ label, value, multiline }: { label: string; value: string; multiline?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); } catch { toast.error("Your browser blocked copying. Select the text instead."); } }
  return (
    <div className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
      <span className="w-20 shrink-0 pt-1.5 text-[13.5px] font-semibold text-ink-2">{label}</span>
      <p className={`min-w-0 flex-1 pt-1 text-[14.5px] leading-relaxed ${multiline ? "max-h-40 overflow-y-auto whitespace-pre-wrap" : "font-bold"}`}>{value}</p>
      <Button size="sm" variant="secondary" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>{done ? <Check className="size-4" strokeWidth={3} /> : <Copy className="size-4" strokeWidth={2.4} />}{done ? "Copied" : "Copy"}</Button>
    </div>
  );
}

function Assist({ item, site, busy, onDone }: { item: ElsewhereItem; site: MarketplaceId; busy: boolean; onDone: (url: string) => void }) {
  const m = MARKETPLACE[site], [url, setUrl] = useState(""), [saving, setSaving] = useState(false);
  async function photos() {
    setSaving(true);
    try {
      for (const [i, src] of item.photos.entries()) {
        const r = await fetch(src); if (!r.ok) throw new Error();
        const blob = await r.blob(), a = document.createElement("a"); a.href = URL.createObjectURL(blob);
        a.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${i + 1}.${blob.type.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg"}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
    } catch { toast.error("Couldn't save the photos. Try again."); } finally { setSaving(false); }
  }
  const step = "text-[15px] font-bold";
  return (
    <ol className="space-y-7">
      <li><p className={step}>1. Copy what you wrote</p>
        <div className="mt-3 rounded-[12px] border border-line"><CopyRow label="Title" value={fitTitle(item.title, m.titleMax)} /><CopyRow label="Price" value={String(item.priceCents / 100)} /><CopyRow label="Details" value={listingText(item) || item.title} multiline /></div>
        {item.photos.length > 0 && <Button size="sm" variant="secondary" className="mt-3" loading={saving} onClick={photos}><Download className="size-4" strokeWidth={2.4} />Save {item.photos.length === 1 ? "the photo" : `${item.photos.length} photos`}</Button>}
      </li>
      <li><p className={step}>2. Post it on {m.name}</p>
        <a href={m.sellUrl} target="_blank" rel="noopener noreferrer" className="meet mt-3 inline-flex h-11 items-center gap-2 rounded-[var(--radius-control)] bg-ink px-5 text-[14.5px] font-semibold text-white">Open {m.name}<ExternalLink className="size-4" strokeWidth={2.4} /></a></li>
      <li><form onSubmit={(e) => { e.preventDefault(); onDone(url); }}><p className={step}>3. Bring back the link</p>
        <div className="mt-3"><Field label={`Link to your ${m.name} listing`} hint="We use it to remind you to take it down once the item sells."><Input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`https://${m.hosts[0]}/…`} /></Field></div>
        <Button type="submit" className="mt-4" loading={busy}>Save link</Button></form></li>
    </ol>
  );
}

interface Prep { categories: { id: string; name: string }[]; categoryId: string | null; conditionId: string | null; conditions: { id: string; name: string }[]; aspects: { name: string; many: boolean; free: boolean; values: string[] }[] }
/** Only what the seller already told us about the item. Anything else is left for them to fill in. */
function known(item: ElsewhereItem, aspect: Prep["aspects"][number]) {
  const k = aspect.name.toLowerCase(), spec = Object.entries(item.specs).find(([n]) => n.replace(/_/g, " ").toLowerCase() === k)?.[1];
  const v = k === "brand" ? item.brand : k === "model" ? item.model : spec != null ? String(spec) : null;
  if (!v) return "";
  return aspect.values.find((x) => x.toLowerCase() === v.toLowerCase()) ?? (aspect.free ? v : "");
}
function EbayForm({ item, busy, onPost }: { item: ElsewhereItem; busy: boolean; onPost: (b: Record<string, unknown>) => void }) {
  const [title, setTitle] = useState(fitTitle(item.title, 80)), [prep, setPrep] = useState<Prep | null>(null), [failed, setFailed] = useState<string | null>(null);
  const [category, setCategory] = useState<string | undefined>(), [cond, setCond] = useState(""), [vals, setVals] = useState<Record<string, string>>({}), [offers, setOffers] = useState(true);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true; setFailed(null);
    api<Prep>(`/api/listings/${item.id}/postings`, { body: { action: "ebay_prepare", title: fitTitle(item.title, 80), ...(category ? { categoryId: category } : {}) }, quiet: true })
      .then((p) => { if (!on) return; setPrep((old) => ({ ...p, categories: old?.categories.length ? old.categories : p.categories })); setCond(p.conditionId ?? ""); setVals((v) => Object.fromEntries(p.aspects.map((a) => [a.name, v[a.name] || known(item, a)]))); })
      .catch((e: Error) => on && setFailed(e.message));
    return () => { on = false; };
  }, [category, round]); // eslint-disable-line react-hooks/exhaustive-deps
  if (failed) return <div className="space-y-4"><p className="text-[15px]">{failed}</p><Button onClick={() => { setPrep(null); setRound((r) => r + 1); }}>Try again</Button></div>;
  if (!prep) return <div className="space-y-3" role="status" aria-label="Asking eBay what it needs">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-[10px]" />)}</div>;
  if (!prep.categoryId) return <p className="text-[15px]">eBay couldn&apos;t find a category for this title. Make the title more specific under Edit details, then try again.</p>;
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      const aspects = Object.fromEntries(prep.aspects.map((a) => [a.name, a.many ? vals[a.name].split(",").map((s) => s.trim()).filter(Boolean) : [vals[a.name].trim()]]));
      onPost({ title, categoryId: prep.categoryId, conditionId: cond, aspects, takeOffers: offers });
    }}>
      <Field label="Title on eBay" hint={`${title.length} of 80 characters`}><Input value={title} maxLength={80} minLength={3} required onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Category"><Select value={prep.categoryId} onChange={(e) => setCategory(e.target.value)}>{prep.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <Field label="Condition" hint="eBay's own wording. Choose the one that's true."><Select required value={cond} onChange={(e) => setCond(e.target.value)}><option value="" disabled>Choose</option>{prep.conditions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      {prep.aspects.map((a) => (
        <Field key={a.name} label={a.name} hint={a.many ? "Separate more than one with commas" : undefined}>
          {a.free || a.many ? <Input required maxLength={a.many ? 300 : 65} list={`asp-${a.name}`} value={vals[a.name] ?? ""} onChange={(e) => setVals({ ...vals, [a.name]: e.target.value })} />
            : <Select required value={vals[a.name] ?? ""} onChange={(e) => setVals({ ...vals, [a.name]: e.target.value })}><option value="" disabled>Choose</option>{a.values.map((v) => <option key={v}>{v}</option>)}</Select>}
        </Field>))}
      {prep.aspects.filter((a) => a.free || a.many).map((a) => <datalist key={a.name} id={`asp-${a.name}`}>{a.values.map((v) => <option key={v} value={v} />)}</datalist>)}
      <Switch checked={offers} onCheckedChange={setOffers} label="Take offers" description="Your agent answers them inside your minimum, after about what eBay keeps. It asks you first, unless you let it sell without asking. Some categories don't allow offers." />
      <p className="text-[13.5px] leading-relaxed text-ink-2">It goes up at {usd(item.priceCents)} with your photos and description, using your shipping, payment and return settings on eBay. eBay&apos;s fees apply if it sells there.</p>
      <Button type="submit" className="w-full" loading={busy}>Post on eBay</Button>
    </form>
  );
}
