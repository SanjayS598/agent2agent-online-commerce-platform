"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Check, FileSpreadsheet, ImagePlus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, usd } from "@/lib/client/api";
import { uploadQuietly } from "@/lib/client/upload";
import { type FeeRate, sellerNet } from "@/lib/domain/fees";
import type { Condition } from "@/lib/catalog";
import { type ImportItem, type ImportResult, MAX_IMPORT, readListings, TEMPLATE } from "@/lib/import";
import { Button, Field, Input, MoneyInput, Segmented, Select, Switch, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

interface Row extends ImportItem { id: string; photos: string[]; error?: string; duplicate?: boolean }
const CONDITIONS: [Condition, string][] = [["new", "New"], ["like_new", "Like new"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]];
const CUTS = [{ value: "0", label: "Nothing" }, { value: "10", label: "10%" }, { value: "15", label: "15%" }, { value: "25", label: "25%" }];
const blank = (): Row => ({ id: crypto.randomUUID(), title: "", description: "", priceCents: null, condition: null, category: null, brand: null, note: null, photos: [] });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ImportListings({ userId, categories, fee, pickupFee }: { userId: string; categories: { slug: string; name: string; ships: boolean }[]; fee: FeeRate; pickupFee: FeeRate }) {
  const [rows, setRows] = useState<Row[]>([]), [skipped, setSkipped] = useState<ImportResult["skipped"]>([]), [problem, setProblem] = useState<string | null>(null);
  const [cut, setCut] = useState("10"), [ships, setShips] = useState(true), [pickup, setPickup] = useState(true);
  const [busy, setBusy] = useState<{ done: number; of: number } | null>(null), [up, setUp] = useState<{ id: string; title: string }[]>([]), [drag, setDrag] = useState(false), [loaded, setLoaded] = useState(false);
  const file = useRef<HTMLInputElement>(null), key = `import:${userId}`;

  // Adding photos to a long list takes a while, so unfinished items wait in this browser.
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(key) ?? "[]"); if (Array.isArray(s)) setRows(s); } catch { /* start empty */ } setLoaded(true); }, [key]);
  useEffect(() => { if (!loaded) return; try { if (rows.length) localStorage.setItem(key, JSON.stringify(rows)); else localStorage.removeItem(key); } catch { /* private window */ } }, [rows, key, loaded]);

  const edit = (id: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, error: undefined, duplicate: undefined, ...p } : r)));
  async function read(f: File | undefined) {
    if (!f) return;
    setProblem(null); setSkipped([]);
    if (f.size > 8 * 1024 * 1024) return setProblem("That file is over 8 MB. Export fewer listings at a time.");
    if (/\.(xlsx?|numbers|pdf|zip)$/i.test(f.name)) return setProblem("Open that file and save it as CSV first. In Excel, that's under File, Save As.");
    const bytes = new Uint8Array(await f.arrayBuffer()), wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    const r = readListings(new TextDecoder(wide ? "utf-16le" : "utf-8").decode(bytes));
    setProblem(r.problem); setSkipped(r.skipped);
    const have = new Set(rows.map((x) => `${x.title}|${x.priceCents}`)), fresh = r.items.filter((x) => !have.has(`${x.title}|${x.priceCents}`)).slice(0, Math.max(0, MAX_IMPORT - rows.length));
    setRows((rs) => [...rs.filter((x) => x.title || x.photos.length), ...fresh.map((x) => ({ ...blank(), ...x }))]);
    if (fresh.length) toast.success(`Read ${fresh.length} item${fresh.length === 1 ? "" : "s"}`); else if (r.items.length) toast("Those are already in your list");
  }
  function template() { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv" })); a.download = "amidly-listings.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

  const terms = (r: Row) => {
    const byPost = ships && (categories.find((c) => c.slug === r.category)?.ships ?? true), low = Math.round((r.priceCents ?? 0) * (1 - Number(cut) / 100));
    return { byPost, low, net: sellerNet(low, byPost ? fee : pickupFee) };
  };
  const missing = (r: Row) => r.title.trim().length < 3 ? "a title" : !r.priceCents ? "a price" : !r.condition ? "its condition" : !r.category ? "a category" : !r.photos.length ? "a photo" : !terms(r).byPost && !pickup ? "local pickup, because it's too big to ship" : terms(r).net < 1 ? "a higher price" : null;
  const ready = rows.filter((r) => !missing(r) && !r.duplicate);

  async function publish(list: Row[], confirmDuplicate = false) {
    if (busy) return;
    setBusy({ done: 0, of: list.length });
    let good = 0;
    for (const [i, r] of list.entries()) {
      const t = terms(r);
      for (let tries = 0; ; tries++) {
        try {
          const x = await api<{ listingId: string }>("/api/listings", { quiet: true, body: { title: r.title.trim(), description: r.description, category: r.category, brand: r.brand, condition: r.condition, priceCents: r.priceCents, minNetCents: t.net, ships: t.byPost, localPickup: pickup, media: r.photos.map((storagePath) => ({ storagePath, kind: "image" })), publish: true, confirmDuplicate } });
          good++; setUp((u) => [{ id: x.listingId, title: r.title }, ...u]); setRows((rs) => rs.filter((y) => y.id !== r.id));
        } catch (e) {
          if (e instanceof ApiError && e.status === 429 && tries < 6) { await wait(10_000); continue; }
          edit(r.id, { error: (e as Error).message, duplicate: e instanceof ApiError && e.code === "possible_duplicate" });
        }
        break;
      }
      setBusy({ done: i + 1, of: list.length });
    }
    setBusy(null);
    if (good) toast.success(`${good} item${good === 1 ? " is" : "s are"} up. Your agent is looking for buyers.`);
    if (good < list.length) toast.error(`${list.length - good} didn't go up. The reason is next to each one.`);
  }

  return (
    <div className="space-y-12">
      {up.length > 0 && (
        <section role="status" className="snap rounded-[var(--radius-panel)] bg-ink p-5 text-white sm:p-6">
          <h2 className="wide flex items-center gap-3 text-[24px] font-bold leading-tight"><Check className="size-6" strokeWidth={3.4} />{up.length} item{up.length === 1 ? "" : "s"} up on Amidly</h2>
          <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-white/90">Still selling them somewhere else? When one gets a buyer here, take it down there yourself, so you don&apos;t sell the same item twice.</p>
          <Link href="/listings" className="mt-4 inline-flex h-11 items-center rounded-[var(--radius-control)] bg-white px-5 text-[14.5px] font-bold text-ink">See my listings</Link>
        </section>)}

      <section className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <button type="button" onClick={() => file.current?.click()} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void read(e.dataTransfer.files[0]); }}
          className={cn("group lock flex min-h-[220px] flex-col items-start justify-between rounded-[24px] p-6 text-left text-white transition-colors duration-300 sm:p-8", drag ? "bg-ask" : "bg-bid")}>
          <FileSpreadsheet className="lean size-10" strokeWidth={2.2} />
          <span><span className="wide block text-[26px] font-bold leading-tight">{drag ? "Drop it" : "Choose your file"}</span><span className="mt-2 block max-w-[44ch] text-[15px] leading-relaxed text-white/90">A CSV of your listings. We read it in your browser and never upload it.</span></span>
        </button>
        <input ref={file} type="file" hidden aria-label="Listings file" accept=".csv,.tsv,.txt,text/csv" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
        <div className="divide-y divide-line rounded-[24px] border border-line px-6">
          <div className="py-5"><h2 className="text-[16px] font-bold">Selling on eBay?</h2><p className="mt-1 text-[14.5px] leading-relaxed text-ink-2">In Seller Hub, open Reports, then Downloads, and press Download report. Pick Listings, then All active listings.</p></div>
          <div className="py-5"><h2 className="text-[16px] font-bold">Another site with a file?</h2><p className="mt-1 text-[14.5px] leading-relaxed text-ink-2">Most spreadsheets work if they have a Title and a Price column.</p></div>
          <div className="py-5"><h2 className="text-[16px] font-bold">No file, like on Facebook?</h2><p className="mb-3 mt-1 text-[14.5px] leading-relaxed text-ink-2">Type your items in below, or fill in our template.</p><div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => setRows((r) => [...r, blank()])}><Plus className="size-4" strokeWidth={3} />Add an item</Button><Button size="sm" variant="secondary" onClick={template}>Get the template</Button></div></div>
        </div>
      </section>
      {problem && <p role="alert" className="rounded-[14px] bg-bad-soft px-5 py-4 text-[15px] font-semibold text-bad">{problem}</p>}
      {skipped.length > 0 && <details className="rounded-[14px] bg-surface px-5 py-4 text-[14.5px]"><summary className="cursor-pointer font-bold">Left out {skipped.length} item{skipped.length === 1 ? "" : "s"}</summary><ul className="mt-3 space-y-1.5">{skipped.slice(0, 100).map((s, i) => <li key={i} className="flex flex-wrap justify-between gap-x-6"><span className="min-w-0 truncate">{s.title}</span><span className="text-ink-2">{s.why}</span></li>)}</ul></details>}

      {rows.length > 0 && <>
        <section className="rounded-[var(--radius-panel)] bg-surface p-5 sm:p-6">
          <h2 className="wide text-[22px] font-bold leading-tight">For all of them</h2>
          <div className="mt-5 grid gap-x-10 gap-y-5 lg:grid-cols-2">
            <Field label="How far may your agent come down?" hint="From each asking price. Buyers never see this, and you can change it for each listing later."><Segmented value={cut} onChange={setCut} options={CUTS} /></Field>
            <div className="divide-y-2 divide-line"><Switch checked={ships} onCheckedChange={setShips} label="Ship them" description="The buyer pays. Things too big for a carrier are pickup only." /><Switch checked={pickup} onCheckedChange={setPickup} label="Local pickup" /></div>
          </div>
        </section>

        <section>
          <div className="sticky top-16 z-20 -mx-3 mb-4 flex flex-wrap items-center justify-between gap-3 bg-paper/95 px-3 py-3 backdrop-blur-md">
            <p className="text-[15px]"><b className="wide text-[20px]">{rows.length} item{rows.length === 1 ? "" : "s"}</b>{" "}<span className="ml-2 text-ink-2">{ready.length === rows.length ? "All ready" : `${ready.length} ready`}</span></p>
            <Button variant="bid" disabled={!ready.length || (!ships && !pickup)} loading={!!busy} onClick={() => publish(ready)}>{busy ? `${busy.done} of ${busy.of}` : ready.length ? `Publish ${ready.length}` : "Publish"}</Button>
          </div>
          <ul className="space-y-3"><AnimatePresence initial={false}>{rows.map((r) => (
            <motion.li key={r.id} layout="position" exit={{ opacity: 0, x: 80 }} transition={{ type: "spring", stiffness: 320, damping: 30 }}>
              <ItemRow r={r} edit={(p) => edit(r.id, p)} addPhoto={(path) => setRows((rs) => rs.map((x) => (x.id === r.id && x.photos.length < 12 ? { ...x, error: undefined, photos: [...x.photos, path] } : x)))} remove={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} categories={categories} missing={missing(r)} low={terms(r)} locked={!!busy} onAnyway={() => publish([r], true)} />
            </motion.li>))}</AnimatePresence></ul>
          <Button variant="secondary" className="mt-4" onClick={() => setRows((r) => [...r, blank()])} disabled={rows.length >= MAX_IMPORT}><Plus className="size-4" strokeWidth={3} />Add an item</Button>
        </section>
      </>}
    </div>
  );
}

function ItemRow({ r, edit, addPhoto, remove, categories, missing, low, locked, onAnyway }: { r: Row; edit: (p: Partial<Row>) => void; addPhoto: (path: string) => void; remove: () => void; categories: { slug: string; name: string }[]; missing: string | null; low: { low: number; net: number; byPost: boolean }; locked: boolean; onAnyway: () => void }) {
  const pics = useRef<HTMLInputElement>(null), [adding, setAdding] = useState(0), [drag, setDrag] = useState(false), [words, setWords] = useState(false);
  async function add(files: FileList | null) {
    const list = Array.from(files ?? []).filter((f) => f.type.startsWith("image/")).slice(0, 12 - r.photos.length);
    setAdding((n) => n + list.length);
    for (const f of list) {
      for (let tries = 0; ; tries++) {
        try { addPhoto(await uploadQuietly(f)); }
        catch (e) { if (e instanceof ApiError && e.status === 429 && tries < 6) { await wait(10_000); continue; } toast.error((e as Error).message || "Upload failed. Try again."); }
        break;
      }
      setAdding((n) => n - 1);
    }
  }
  return (
    <fieldset disabled={locked} aria-label={r.title || "New item"} className={cn("grid gap-4 rounded-[var(--radius-panel)] border-2 p-4 transition-colors sm:grid-cols-[132px_minmax(0,1fr)]", r.error ? "border-bad" : missing ? "border-line" : "border-ink")}>
      <button type="button" onClick={() => pics.current?.click()} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void add(e.dataTransfer.files); }} aria-label={`Add photos of ${r.title || "this item"}`}
        className={cn("group relative grid aspect-[5/2] w-full place-items-center overflow-hidden rounded-[14px] text-center sm:aspect-square", drag ? "bg-bid text-white" : "bg-surface")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {r.photos[0] && <img src={`/api/media/${r.photos[0]}`} alt="" className="absolute inset-0 size-full object-cover" />}
        {adding > 0 ? <span className="live-dot scale-150" /> : r.photos.length ? <span className="num absolute bottom-2 right-2 rounded-full bg-ink px-2.5 py-1 text-[12.5px] font-bold text-white">{r.photos.length}</span> : <span><ImagePlus className="lean mx-auto size-7" strokeWidth={2.4} /><span className="mt-1.5 block text-[13.5px] font-bold">Add photos</span></span>}
      </button>
      <input ref={pics} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/heic" aria-label="Photos" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      <div className="min-w-0 space-y-3">
        <div className="flex gap-2"><Input aria-label="Title" value={r.title} onChange={(e) => edit({ title: e.target.value })} maxLength={120} placeholder="What is it?" className="font-bold" /><Button type="button" variant="ghost" aria-label={`Remove ${r.title || "this item"}`} onClick={remove} className="shrink-0 px-3"><X className="size-4" strokeWidth={3} /></Button></div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          <MoneyInput aria-label="Price" cents={r.priceCents} onCents={(c) => edit({ priceCents: c })} placeholder="Price" />
          <Select aria-label="Condition" value={r.condition ?? ""} onChange={(e) => edit({ condition: e.target.value as Condition })}><option value="" disabled>Condition</option>{CONDITIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          <Select aria-label="Category" value={r.category ?? ""} onChange={(e) => edit({ category: e.target.value })} className="col-span-2 lg:col-span-1"><option value="" disabled>Category</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select>
        </div>
        {words && <Textarea aria-label="Description" value={r.description} onChange={(e) => edit({ description: e.target.value })} maxLength={4000} placeholder="Say how old it is, how well it works, and any damage. Your agent answers buyers from this." />}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[14px]">
          <button type="button" className="font-bold" onClick={() => setWords((w) => !w)}><span className="meet-line">{words ? "Hide description" : r.description ? "Edit description" : "Add a description"}</span></button>
          <span className={missing ? "text-ink-2" : "num font-semibold text-good"}>{missing ? `Needs ${missing}` : `Ready. Your agent stops at ${usd(low.low)}${low.byPost ? "" : ", pickup only"}`}</span>
          {r.note && <span className="text-ink-2">{r.note}</span>}
        </div>
        {r.error && <p role="alert" className="flex flex-wrap items-center gap-3 text-[14px] font-semibold text-bad">{r.error}{r.duplicate && <Button type="button" size="sm" variant="secondary" onClick={onAnyway}>Publish it anyway</Button>}</p>}
      </div>
    </fieldset>
  );
}
