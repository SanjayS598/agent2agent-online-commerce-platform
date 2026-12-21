"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { uploadMedia } from "@/lib/client/upload";
import { Button, Field, Input, MoneyInput, Select, Switch, Textarea, Segmented } from "@/components/ui";

export type SellPrefill = { itemId?: string; title?: string; category?: string; condition?: string; productKey?: string | null; estimateCents?: number | null; image?: string | null };

export function SellForm({ prefill, categories, onDone }: { prefill: SellPrefill; categories: { slug: string; name: string }[]; onDone?: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(prefill.title ?? "");
  const [category, setCategory] = useState(prefill.category ?? "other");
  const [condition, setCondition] = useState(prefill.condition ?? "good");
  const [description, setDescription] = useState("");
  const [defects, setDefects] = useState("");
  const [price, setPrice] = useState<number | null>(prefill.estimateCents ? Math.round(prefill.estimateCents * 1.08 / 500) * 500 : null);
  const [min, setMin] = useState<number | null>(prefill.estimateCents ? Math.round(prefill.estimateCents * 0.92 / 500) * 500 : null);
  const [ships, setShips] = useState(true);
  const [pickup, setPickup] = useState(true);
  const [autoSell, setAutoSell] = useState(false);
  const [strategy, setStrategy] = useState<"balanced" | "quick" | "max_price">("balanced");
  const [media, setMedia] = useState<{ path: string; preview: string }[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  async function add(files: FileList | null) {
    for (const f of Array.from(files ?? []).slice(0, 12 - media.length)) {
      setUploading((n) => n + 1);
      try { const path = await uploadMedia(f); setMedia((m) => [...m, { path, preview: URL.createObjectURL(f) }]); }
      catch (e) { toast.error((e as Error).message || "Upload failed"); }
      finally { setUploading((n) => n - 1); }
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!price || !min) return toast.error("Set an asking price and a minimum.");
    if (min > price) return toast.error("Your minimum can't be above the asking price.");
    setBusy(true);
    try {
      const r = await api<{ listingId: string }>("/api/listings", { body: {
        title, category, condition, description, defects: defects.split("\n").map((d) => d.trim()).filter(Boolean), priceCents: price, minPriceCents: min,
        ships, localPickup: pickup, autoSell, strategy, itemId: prefill.itemId ?? null, productKey: prefill.productKey ?? null, media: media.map((m) => ({ storagePath: m.path })),
      } });
      toast.success("Listed. Your agent is looking for buyers.");
      onDone?.();
      router.push(`/marketplace/${r.listingId}`);
    } catch { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {prefill.image && !media.length && /* eslint-disable-next-line @next/next/no-img-element */ <img src={prefill.image} alt="" className="size-16 rounded-[10px] object-cover" />}
        {media.map((m) => (
          <div key={m.path} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.preview} alt="" className="size-16 rounded-[10px] object-cover" />
            <button type="button" onClick={() => setMedia((x) => x.filter((y) => y !== m))} className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-ink text-white" aria-label="Remove photo"><X className="size-3" /></button>
          </div>
        ))}
        {uploading > 0 && <div className="grid size-16 place-items-center rounded-[10px] bg-surface"><Loader2 className="size-4 animate-spin" /></div>}
        <button type="button" onClick={() => file.current?.click()} className="grid size-16 place-items-center rounded-[10px] border border-dashed border-line-2 text-muted hover:border-ink hover:text-ink" aria-label="Add photos"><ImagePlus className="size-5" /></button>
        <input ref={file} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/heic" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>
      <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={120} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
        <Field label="Condition"><Select value={condition} onChange={(e) => setCondition(e.target.value)}>{[["new", "New"], ["like_new", "Like new"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      </div>
      <Field label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} placeholder="What's included, how it's been used, why you're selling." /></Field>
      <Field label="Known defects" hint="One per line. Disclosed defects protect you in disputes."><Textarea value={defects} onChange={(e) => setDefects(e.target.value)} className="min-h-16" placeholder="Small scratch on the lid" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Asking price" hint={prefill.estimateCents ? `Market estimate ${(prefill.estimateCents / 100).toFixed(0)} USD` : undefined}><MoneyInput cents={price} onCents={setPrice} required /></Field>
        <Field label="Your minimum" hint="Never shown to buyers"><MoneyInput cents={min} onCents={setMin} required /></Field>
      </div>
      <Field label="How your agent negotiates"><Segmented value={strategy} onChange={setStrategy} options={[{ value: "quick", label: "Sell fast" }, { value: "balanced", label: "Balanced" }, { value: "max_price", label: "Hold for price" }]} /></Field>
      <div className="divide-y divide-line border-y border-line">
        <Switch checked={ships} onCheckedChange={setShips} label="Ship it" description="Your agent buys the label and schedules a pickup." />
        <Switch checked={pickup} onCheckedChange={setPickup} label="Local pickup" description="Meet at your preferred public spot. The buyer confirms with a code." />
        <Switch checked={autoSell} onCheckedChange={setAutoSell} label="Sell without asking me" description="Your agent may accept any deal at or above your minimum." />
      </div>
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={uploading > 0 || (!ships && !pickup)}>List it</Button>
    </form>
  );
}
