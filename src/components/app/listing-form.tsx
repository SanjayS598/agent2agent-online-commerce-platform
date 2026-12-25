"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, usd } from "@/lib/client/api";
import { uploadMedia } from "@/lib/client/upload";
import { describeFee, type FeeRate, minPriceForNet, platformFee, sellerNet, type ShippingPayer } from "@/lib/domain/fees";
import type { SpecQuestion } from "@/lib/catalog";
import { Button, Dialog, Field, Input, MoneyInput, Select, Switch, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import { DEFAULT_TERMS, Reveal, SellingTerms, termsBody, type Terms } from "./selling-terms";
import { RecommendPrice } from "./recommend-price";

export type Cat = { slug: string; name: string; questions: SpecQuestion[]; subs: string[]; box: [number, number, number]; pounds: number };
export type ListingPrefill = { itemId?: string; title?: string; category?: string; subcategory?: string | null; condition?: string; productKey?: string | null; brand?: string | null; specs?: Record<string, string | number>; images?: string[]; minNetCents?: number | null; missionId?: string; missionTitle?: string };
const CONDITIONS = [["new", "New", "Never used"], ["like_new", "Like new", "No visible wear"], ["good", "Good", "Light wear, works perfectly"], ["fair", "Fair", "Clear wear, works"], ["poor", "Poor", "Heavy wear or faults"]] as const;
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function ListingForm({ prefill, categories, feeRate: shipRate, pickupRate, shipping }: { prefill: ListingPrefill; categories: Cat[]; feeRate: FeeRate; pickupRate: FeeRate; shipping: Record<string, number> }) {
  const router = useRouter();
  const [f, setF] = useState({ title: prefill.title ?? "", description: "", category: prefill.category ?? "", subcategory: prefill.subcategory ?? "", brand: prefill.brand ?? "", model: "", condition: prefill.condition ?? "", conditionNotes: "", defects: "", accessories: "", serial: "" });
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const [specs, setSpecs] = useState<Record<string, string | number>>(prefill.specs ?? {});
  const [media, setMedia] = useState<{ path: string; preview: string; kind: "image" | "video" }[]>([]);
  const [uploading, setUploading] = useState(0);
  const [price, setPrice] = useState<number | null>(null);
  const [min, setMin] = useState<number | null>(prefill.minNetCents ?? null);
  const [ships, setShips] = useState(true), [pickup, setPickup] = useState(true), [payer, setPayer] = useState<ShippingPayer>("buyer"), [returns, setReturns] = useState(true);
  // The box starts as a usual one for the category, until the seller measures theirs.
  const [mine, setMine] = useState<Partial<Record<"lb" | "l" | "w" | "h", string>>>({});
  const [quoted, setQuoted] = useState<{ key: string; cents: number | null; tooBig: boolean } | null>(null);
  const [terms, setTerms] = useState<Terms>(DEFAULT_TERMS);
  const [wait, setWait] = useState(true);
  const [busy, setBusy] = useState<"publish" | "draft" | null>(null);
  const [dup, setDup] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);

  const cat = categories.find((c) => c.slug === f.category);
  const fields = (cat?.questions ?? []).filter((q) => !["issues", "accessories"].includes(q.key));
  const size = { lb: mine.lb ?? String(cat?.pounds ?? ""), l: mine.l ?? String(cat?.box[0] ?? ""), w: mine.w ?? String(cat?.box[1] ?? ""), h: mine.h ?? String(cat?.box[2] ?? "") };
  const box = [Number(size.l), Number(size.w), Number(size.h)] as [number, number, number], weightOz = Math.ceil(Number(size.lb) * 16);
  const boxOk = weightOz >= 1 && weightOz <= 2400 && box.every((x) => x >= 1 && x <= 108), quoteKey = boxOk && ships && cat ? JSON.stringify([weightOz, box, price ?? 0]) : "";
  useEffect(() => {
    if (!quoteKey) return;
    const [w, b, v] = JSON.parse(quoteKey), t = setTimeout(() => { api<{ cents: number | null; tooBig: boolean }>("/api/listings/shipping", { quiet: true, body: { weightOz: w, box: b, valueCents: v } }).then((r) => setQuoted({ key: quoteKey, ...r }), () => {}); }, 500);
    return () => clearTimeout(t);
  }, [quoteKey]);
  const fullShip = ships && cat ? quoted?.cents ?? shipping[cat.slug] ?? 0 : 0, tooBig = ships && !!quoteKey && quoted?.key === quoteKey && quoted.tooBig;
  const sellerShip = payer === "seller" ? fullShip : payer === "split" ? Math.floor(fullShip / 2) : 0;
  const feeRate = ships ? shipRate : pickupRate;
  const net = price ? sellerNet(price, feeRate, sellerShip) : null;
  const floor = min ? minPriceForNet(min, feeRate, sellerShip) : null;
  const over = !!(floor && price && floor > price);

  async function add(files: FileList | null) {
    for (const x of Array.from(files ?? []).slice(0, 12 - media.length)) {
      setUploading((n) => n + 1);
      try { const path = await uploadMedia(x); const preview = URL.createObjectURL(x); urls.current.push(preview); setMedia((m) => [...m, { path, preview, kind: x.type.startsWith("video/") ? "video" : "image" }]); }
      catch (e) { if (!(e instanceof ApiError)) toast.error((e as Error).message || "Upload failed. Try again."); }
      finally { setUploading((n) => n - 1); }
    }
  }
  const missing = !f.title.trim() ? "Give it a title" : !f.category ? "Choose a category" : !f.condition ? "Choose its condition" : !price ? "Set an asking price" : !min ? "Set the least you'd accept" : over ? "Your minimum is above what this price pays you" : !ships && !pickup ? "Offer shipping, pickup, or both" : ships && !boxOk ? "Enter the weight and size of the packed box" : tooBig ? "That box is too big to ship. Offer local pickup instead" : terms.strategy === "deadline" && !terms.deadline ? "Choose the date to sell by" : !media.length && !prefill.images?.length ? "Add at least one photo" : null;

  async function submit(publish: boolean, confirmDuplicate = false) {
    if (publish && missing) return toast.error(missing);
    setBusy(publish ? "publish" : "draft");
    try {
      const r = await api<{ listingId: string; status: string }>("/api/listings", { quiet: true, body: {
        ...termsBody(terms), title: f.title, description: f.description, category: f.category, subcategory: f.subcategory || null, brand: f.brand || null, model: f.model || null, productKey: prefill.productKey ?? null,
        specs: Object.fromEntries(Object.entries(specs).filter(([, v]) => v !== "")), condition: f.condition, conditionNotes: f.conditionNotes || null, defects: lines(f.defects), accessories: lines(f.accessories), serial: f.serial || null,
        priceCents: price, minNetCents: min, ships, localPickup: pickup, shippingPayer: payer, ...(ships && boxOk ? { weightOz, box } : {}), acceptsReturns: returns, itemId: prefill.itemId ?? null, missionId: prefill.missionId ?? null, publishAfterReplacement: !!prefill.missionId && wait,
        media: media.map((m) => ({ storagePath: m.path, kind: m.kind })), publish, confirmDuplicate,
      } });
      toast.success(r.status === "active" ? "Published. Your agent is looking for buyers." : prefill.missionId && publish ? "Saved. It goes live when your replacement arrives." : "Draft saved");
      router.push(`/marketplace/${r.listingId}`);
    } catch (e) {
      setBusy(null);
      if (e instanceof ApiError && e.code === "possible_duplicate") setDup(e.message); else toast.error((e as Error).message);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(true); }} className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-14">
        {prefill.missionId && <div className="rounded-[14px] bg-bid-soft px-5 py-4 text-[14.5px] font-medium">This is the selling half of {prefill.missionTitle ? <b className="font-bold">{prefill.missionTitle}</b> : "your upgrade"}. <Switch checked={wait} onCheckedChange={setWait} label="Publish only after my replacement arrives" description="You're never left without one." /></div>}
        <Block title="Photos">
          <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void add(e.dataTransfer.files); }} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {!media.length && prefill.images?.map((src) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={src} src={src} alt="" className="seam aspect-square w-full rounded-[14px] object-cover" />)}
            <AnimatePresence>
              {media.map((m) => (
                <motion.div key={m.path} layout initial={{ clipPath: "inset(0 50% 0 50% round 18px)" }} animate={{ clipPath: "inset(0 0% 0 0% round 18px)" }} exit={{ clipPath: "inset(0 50% 0 50% round 18px)" }} transition={{ type: "spring", stiffness: 170, damping: 24 }} className="relative aspect-square">
                  {m.kind === "video" ? <video src={m.preview} muted playsInline autoPlay loop className="size-full object-cover" /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.preview} alt="" className="size-full object-cover" />}
                  <button type="button" onClick={() => setMedia((x) => x.filter((y) => y !== m))} className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-ink text-white transition-transform hover:rotate-90" aria-label="Remove"><X className="size-4" strokeWidth={3} /></button>
                </motion.div>
              ))}
            </AnimatePresence>
            {uploading > 0 && <div className="grid aspect-square place-items-center rounded-[14px] bg-surface"><span className="live-dot scale-150" /></div>}
            <button type="button" onClick={() => file.current?.click()} className={cn("group grid aspect-square place-items-center rounded-[14px] text-center transition-colors duration-300", media.length || prefill.images?.length ? "" : "col-span-3 aspect-auto h-44 sm:col-span-5", drag ? "bg-bid text-white" : "bg-surface hover:bg-line")}>
              <span><ImagePlus className="lean mx-auto size-8" strokeWidth={2.4} /><span className="mt-2 block text-[14px] font-bold">{drag ? "Drop them" : "Add photos or video"}</span></span>
            </button>
            <input ref={file} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
          </div>
          <p className="text-[13.5px] text-ink-2">Use your own photos and show any damage. We remove the location from photos, but not from videos.</p>
        </Block>

        <Block title="What it is">
          <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} required minLength={3} maxLength={120} placeholder="MacBook Air 13-inch M4, 16GB" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category"><Select value={f.category} onChange={(e) => setF((s) => ({ ...s, category: e.target.value, subcategory: "" }))} required><option value="" disabled>Choose one</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
            <Field label="Type"><Select value={f.subcategory} onChange={(e) => set("subcategory", e.target.value)} disabled={!cat}><option value="">{cat ? "Not sure" : "Choose a category first"}</option>{cat?.subs.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Brand"><Input value={f.brand} onChange={(e) => set("brand", e.target.value)} maxLength={60} /></Field>
            <Field label="Model"><Input value={f.model} onChange={(e) => set("model", e.target.value)} maxLength={80} /></Field>
          </div>
          <Reveal show={fields.length > 0}>
            <div key={f.category} className="snap grid gap-3 rounded-[14px] bg-surface p-4 sm:grid-cols-2 sm:p-5">
              {fields.map((q) => (
                <Field key={q.key} label={q.ask} hint={q.unit ? `In ${q.unit}` : undefined}>
                  {q.kind === "choice" || q.kind === "boolean" ? <Select value={String(specs[q.key] ?? "")} onChange={(e) => setSpecs((s) => ({ ...s, [q.key]: e.target.value }))}><option value="">Skip</option>{(q.kind === "boolean" ? ["Yes", "No"] : q.options ?? []).map((o) => <option key={o}>{o}</option>)}</Select>
                    : <Input value={specs[q.key] ?? ""} inputMode={q.kind === "number" ? "decimal" : undefined} maxLength={120} onChange={(e) => setSpecs((s) => ({ ...s, [q.key]: q.kind === "number" ? (e.target.value.trim() === "" ? "" : Number.isFinite(+e.target.value) ? +e.target.value : e.target.value) : e.target.value }))} />}
                </Field>
              ))}
            </div>
          </Reveal>
          <Field label="Description" hint="Your agent answers buyers from what you write here. Your agent never adds facts you didn't write."><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={4000} className="min-h-32" /></Field>
        </Block>

        <Block title="Condition">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Condition">
            {CONDITIONS.map(([v, l, d], i) => { const on = f.condition === v; return <button key={v} type="button" role="radio" aria-checked={on} onClick={() => set("condition", v)} className={cn("rounded-[16px] p-3.5 flex flex-col items-stretch justify-start text-left transition-[background,color,transform] duration-300 active:scale-95", on ? "bg-ink text-white" : "bg-surface hover:bg-line")}><span className="mb-2.5 flex gap-1" aria-hidden>{[0, 1, 2, 3, 4].map((k) => <motion.span key={k} className={cn("h-1.5 flex-1 rounded-full", k < 5 - i ? (on ? "bg-white" : "bg-ink") : on ? "bg-white/25" : "bg-line-2")} animate={{ scaleY: on ? [1, 2.2, 1] : 1 }} transition={{ delay: k * 0.05 }} />)}</span><span className="block text-[14.5px] font-bold">{l}</span><span className={cn("mt-0.5 block text-[12.5px] leading-snug", on ? "text-white/75" : "text-ink-2")}>{d}</span></button>; })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Known defects and cosmetic damage" hint="One per line. What you disclose protects you in a dispute."><Textarea value={f.defects} onChange={(e) => set("defects", e.target.value)} placeholder="Small scratch on the lid" /></Field>
            <Field label="What's included" hint="One per line"><Textarea value={f.accessories} onChange={(e) => set("accessories", e.target.value)} placeholder={"Charger\nOriginal box"} /></Field>
          </div>
          <Field label="Serial number" hint="Optional and never shown. We keep only a scrambled copy, to catch stolen items and duplicate listings."><Input value={f.serial} onChange={(e) => set("serial", e.target.value)} maxLength={60} autoComplete="off" className="max-w-[320px]" /></Field>
        </Block>

        <Block title="Handing it over">
          <div className="divide-y-2 divide-line border-y-2 border-line">
            <Switch checked={ships} onCheckedChange={setShips} label="Ship it" description="Your agent gets the label once the buyer has paid. You pack the box and send it." />
            <Switch checked={pickup} onCheckedChange={setPickup} label="Local pickup" description="Meet at your preferred public place. The buyer confirms with a code." />
            <Switch checked={returns} onCheckedChange={setReturns} label="Accept returns" description="Within 14 days. Items that aren't as described can always be returned." />
          </div>
          <Reveal show={ships && !!cat}><div className="pb-5">
            <p className="text-[15px] font-bold">The packed box</p>
            <p className="mb-3 mt-1 max-w-[60ch] text-[13.5px] text-ink-2">Carriers price by weight and size. If they measure more than you enter, the difference comes out of your payout.</p>
            <div className="grid max-w-[560px] grid-cols-2 gap-3 sm:grid-cols-4">{([["lb", "Weight, lb"], ["l", "Length, in"], ["w", "Width, in"], ["h", "Height, in"]] as const).map(([k, label]) => <Field key={k} label={label}><Input inputMode="decimal" value={size[k]} onChange={(e) => setMine((s) => ({ ...s, [k]: e.target.value.replace(/[^\d.]/g, "") }))} className="num" /></Field>)}</div>
            {tooBig && <p className="mt-3 text-[14px] font-semibold text-bad">That&apos;s too big or heavy for a carrier. Offer local pickup instead.</p>}
          </div></Reveal>
          <Reveal show={ships}><Field label="Who pays for shipping" hint={fullShip ? `Usually around ${usd(fullShip)} for this box.` : undefined} className="max-w-[320px]"><Select value={payer} onChange={(e) => setPayer(e.target.value as ShippingPayer)}><option value="buyer">The buyer</option><option value="split">Split it</option><option value="seller">I do</option></Select></Field></Reveal>
        </Block>

        <Block title="Price">
          <RecommendPrice selected={price} onPick={(c) => setPrice(c)} disabled={!f.title.trim() || !f.category || !f.condition ? "Add a title, category and condition first." : undefined}
            input={() => ({ title: f.title, category: f.category, productKey: prefill.productKey ?? null, condition: f.condition, specs: Object.fromEntries(Object.entries(specs).filter(([, v]) => v !== "")), defects: lines(f.defects), ships, shippingPayer: payer })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Asking price"><MoneyInput cents={price} onCents={setPrice} required /></Field>
            <Field label="Least you'd accept, after fees" hint="What lands in your account. Only your agent knows it." error={over ? `At ${usd(price)} you'd receive ${usd(net)}. Raise the price or lower this.` : undefined}><MoneyInput cents={min} onCents={setMin} required /></Field>
          </div>
        </Block>

        <Block title="How your agent sells it"><SellingTerms value={terms} onChange={setTerms} ships={ships} /></Block>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="lock rounded-[var(--radius-panel)] bg-ink p-6 text-white">
          <p className="text-[14px] font-semibold text-white/80">You&apos;d receive</p>
          <motion.p key={net ?? 0} initial={{ scaleY: 0.6, opacity: 0.4 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ type: "spring", bounce: 0.5, duration: 0.45 }} className="display num mt-2 origin-bottom text-[48px]">{net ? usd(Math.round(net / 100) * 100) : "$0"}</motion.p>
          <dl className="num mt-5 space-y-2 border-t-2 border-white/15 pt-4 text-[14px]">
            <div className="flex justify-between"><dt className="text-white/75">Asking price</dt><dd className="font-semibold">{usd(price ?? 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-white/75">Fee, {describeFee(feeRate)}</dt><dd className="font-semibold">−{usd(price ? platformFee(price, feeRate) : 0)}</dd></div>
            {sellerShip > 0 && <div className="flex justify-between"><dt className="text-white/75">Your shipping share</dt><dd className="font-semibold">−{usd(sellerShip)}</dd></div>}
            {floor && !over && <div className="flex justify-between border-t-2 border-white/15 pt-2.5"><dt className="text-white/75">Lowest price your agent can take</dt><dd className="font-semibold">{usd(floor)}</dd></div>}
          </dl>
          <Button type="submit" size="lg" loading={busy === "publish"} disabled={!!busy || uploading > 0} className="mt-6 w-full bg-white text-ink hover:text-white">Publish listing</Button>
          <button type="button" onClick={() => submit(false)} disabled={!!busy || !f.title || !f.category || !f.condition || !price || !min || over} className="mt-3 w-full py-1.5 text-[14px] font-semibold text-white/85 hover:text-white disabled:opacity-40">Save as draft</button>
        </div>
        <p className="mt-4 px-2 text-[13.5px] leading-relaxed text-ink-2" aria-live="polite">{missing ?? "Ready. Publishing it is the last thing you have to do until it's time to pack."}</p>
      </aside>

      <Dialog open={!!dup} onOpenChange={(o) => !o && setDup(null)} title="You may have listed this already" description={dup}>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setDup(null)}>Go back</Button><Button type="button" loading={!!busy} onClick={() => { void submit(true, true).then(() => setDup(null)); }}>It&apos;s a different one</Button></div>
      </Dialog>
    </form>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-5"><h2 className="wide text-[28px] font-bold leading-none">{title}</h2>{children}</section>;
}
