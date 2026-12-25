"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, motion } from "motion/react";
import { ImagePlus, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { uploadMedia } from "@/lib/client/upload";
import { Button, Chip, Dialog, EmptyState, Field, Input, MoneyInput, Segmented, Select, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ItemImage } from "./item-image";

export type Item = { id: string; title: string; category: string; condition: string; product_key: string | null; visibility: string; estimated_value_cents: number | null; estimate_confidence: string | null; attractive_offer_cents: number | null; purchase_price_cents: number | null; purchased_at: string | null; never_sell: boolean; image: string | null; listing_id: string | null; is_seeded: boolean; demand: number };
type Filter = "all" | "private" | "discoverable" | "listed";

export function InventoryGrid({ items, categories, focus }: { items: Item[]; categories: { slug: string; name: string }[]; focus?: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [offer, setOffer] = useState<Item | null>(null);
  const [edit, setEdit] = useState<Item | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => { if (focus) document.getElementById(`item-${focus}`)?.scrollIntoView({ block: "center" }); }, [focus]);
  async function act(i: Item, body: Record<string, unknown>, msg: string) { try { await api(`/api/inventory/${i.id}`, { method: "PATCH", body }); toast.success(msg); router.refresh(); } catch { /* the toast says why */ } }
  const shown = items.filter((i) => filter === "all" || i.visibility === filter);
  const menuItem = "cursor-default rounded-[10px] px-3 py-2 text-[14px] font-semibold outline-none data-[highlighted]:bg-surface";
  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <Segmented<Filter> value={filter} onChange={setFilter} options={[{ value: "all", label: `Everything ${items.length}` }, { value: "private", label: "Private" }, { value: "discoverable", label: "Open to offers" }, { value: "listed", label: "Listed" }]} />
        <Button onClick={() => setAdding(true)}><Plus className="size-4" strokeWidth={3} />Add something you own</Button>
      </div>
      {!shown.length ? <EmptyState title={items.length ? "Nothing in this group" : "What do you own?"} body="Add things you own and your agent tracks what they're worth. Your agent tells you when buyers want one, even if you never planned to sell." action={!items.length && <Button onClick={() => setAdding(true)}>Add something</Button>} /> : (
        <motion.div layout className="grid gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence mode="popLayout">
          {shown.map((i) => (
            <motion.div layout key={i.id} id={`item-${i.id}`} exit={{ opacity: 0, scaleX: 0.6 }} transition={{ type: "spring", stiffness: 220, damping: 26 }} className={cn("group", focus === i.id && "rounded-[var(--radius-panel)] ring-4 ring-bid ring-offset-8")}>
              <div className="seam seam-scroll relative aspect-[4/3] overflow-hidden rounded-[14px] bg-surface">
                <ItemImage src={i.image} title={i.title} imgClassName="transition-transform duration-700 ease-[var(--ease-out-quint)] group-hover:scale-[1.07]" />
                <div className="absolute left-3 top-3 flex gap-1.5">{i.never_sell ? <Chip tone="ink">Never sell</Chip> : i.visibility === "listed" ? <Chip tone="ink" live>Listed</Chip> : i.visibility === "discoverable" ? <Chip tone="bid">Open to offers</Chip> : <Chip className="bg-paper">Private</Chip>}</div>
                <Dropdown.Root>
                  <Dropdown.Trigger className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-paper transition-transform duration-300 hover:rotate-90" aria-label={`More for ${i.title}`}><MoreHorizontal className="size-5" strokeWidth={2.6} /></Dropdown.Trigger>
                  <Dropdown.Portal><Dropdown.Content align="end" sideOffset={6} className="lock z-40 min-w-[210px] rounded-[16px] bg-paper p-1.5 shadow-[0_20px_60px_-12px_rgba(0,0,0,.35)]">
                    <Dropdown.Item className={menuItem} onSelect={() => setEdit(i)}>Photos and details</Dropdown.Item>
                    <Dropdown.Item className={menuItem} onSelect={() => act(i, { action: "estimate" }, "Value updated")}>Check its value again</Dropdown.Item>
                    {i.visibility !== "listed" && <>
                      <Dropdown.Item className={menuItem} onSelect={() => act(i, { action: "never_sell", on: !i.never_sell }, i.never_sell ? "You can sell it again" : "Your agent won't touch this one")}>{i.never_sell ? "Allow selling" : "Never sell this"}</Dropdown.Item>
                      <Dropdown.Separator className="my-1 h-0.5 bg-line" />
                      {(["sold", "donated", "discarded"] as const).map((as) => <Dropdown.Item key={as} className={menuItem} onSelect={() => act(i, { action: "dispose", as }, `Marked as ${as}`)}>{as === "sold" ? "Sold it elsewhere" : as === "donated" ? "Donated it" : "Threw it away"}</Dropdown.Item>)}
                    </>}
                  </Dropdown.Content></Dropdown.Portal>
                </Dropdown.Root>
                {i.demand > 0 && !i.never_sell && <span className="num absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-paper px-3 py-1.5 text-[13px] font-bold"><span className="live-dot" />{i.demand} looking for one</span>}
              </div>
              <div className="mt-4 flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="truncate text-[17px] font-bold">{i.title}</p><p className="mt-0.5 text-[13.5px] capitalize text-ink-2">{i.condition.replace("_", " ")}{i.purchase_price_cents ? <span className="normal-case">, paid {usd(i.purchase_price_cents)}</span> : ""}</p></div>
                <div className="shrink-0 text-right"><p className="num wide text-[22px] font-bold leading-tight">{i.estimated_value_cents ? usd(i.estimated_value_cents) : "No estimate"}</p>{i.estimate_confidence && i.estimate_confidence !== "none" && <p className="text-[12.5px] text-ink-2">{i.estimate_confidence} confidence</p>}</div>
              </div>
              {!i.never_sell && <div className="mt-4 flex flex-wrap items-center gap-2">
                {i.listing_id ? <Button size="sm" variant="secondary" href={`/marketplace/${i.listing_id}`}>View listing</Button> : <Button size="sm" href={`/listings/new?item=${i.id}`}>Sell it</Button>}
                {i.visibility !== "listed" && <button onClick={() => setOffer(i)} className="num text-[13.5px] font-bold text-bid"><span className="meet-line">{i.attractive_offer_cents ? `Would sell for ${usd(i.attractive_offer_cents)}` : "Name a price you'd sell at"}</span></button>}
                {i.visibility !== "listed" && <Link href={`/missions/new?kind=trade&item=${i.id}`} className="ml-auto text-[13.5px] font-bold text-ink-2 hover:text-ink"><span className="meet-line">Trade</span></Link>}
              </div>}
            </motion.div>
          ))}
          </AnimatePresence>
        </motion.div>
      )}
      <AddItem open={adding} onOpenChange={setAdding} categories={categories} />
      <OpenToOffers item={offer} onClose={() => setOffer(null)} />
      <EditItem item={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function EditItem({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const router = useRouter();
  const [paid, setPaid] = useState<number | null>(null), [on, setOn] = useState(""), [cond, setCond] = useState("good"), [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (item) { setPaid(item.purchase_price_cents); setOn(item.purchased_at?.slice(0, 10) ?? ""); setCond(item.condition); } }, [item]);
  async function photos(files: FileList | null) {
    if (!files?.length || !item) return;
    setBusy(true);
    try { const add = await Promise.all(Array.from(files).slice(0, 12).map(uploadMedia)); await api(`/api/inventory/${item.id}`, { method: "PATCH", body: { action: "photos", add } }); toast.success(add.length > 1 ? "Photos added" : "Photo added"); router.refresh(); }
    catch (e) { if (!(e instanceof Error && e.constructor.name === "ApiError")) toast.error("Upload failed. Try again."); } finally { setBusy(false); }
  }
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title={item?.title ?? ""} description="Only you can see what you paid and when.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api(`/api/inventory/${item!.id}`, { method: "PATCH", body: { action: "update", condition: cond, purchasePriceCents: paid, purchasedAt: on || null } }); toast.success("Saved"); onClose(); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(false); } }}>
        <button type="button" onClick={() => file.current?.click()} className="group flex w-full items-center justify-center gap-2 rounded-[16px] bg-surface py-6 text-[14.5px] font-bold hover:bg-line"><ImagePlus className="lean size-5" strokeWidth={2.6} />Add photos</button>
        <input ref={file} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/heic" onChange={(e) => { void photos(e.target.files); e.target.value = ""; }} />
        <Field label="Condition"><Select value={cond} onChange={(e) => setCond(e.target.value)}>{[["new", "New"], ["like_new", "Like new"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="What you paid"><MoneyInput cents={paid} onCents={setPaid} /></Field><Field label="When you got it"><Input type="date" value={on} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setOn(e.target.value)} /></Field></div>
        <Button type="submit" className="w-full" loading={busy}>Save</Button>
      </form>
    </Dialog>
  );
}

function AddItem({ open, onOpenChange, categories }: { open: boolean; onOpenChange: (o: boolean) => void; categories: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [title, setTitle] = useState(""); const [category, setCategory] = useState(""); const [condition, setCondition] = useState("good"); const [paid, setPaid] = useState<number | null>(null); const [never, setNever] = useState(false); const [files, setFiles] = useState<File[]>([]); const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add something you own" description="Private by default. Your agent estimates its value from recent sales.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { const r = await api<{ estimate: { cents: number | null } }>("/api/inventory", { body: { title, category: category || undefined, condition, purchasePriceCents: paid, neverSell: never, media: (await Promise.all(files.map(uploadMedia))).map((storagePath) => ({ storagePath })) } }); toast.success(r.estimate.cents ? `Added. Worth about ${usd(r.estimate.cents)}.` : "Added"); onOpenChange(false); setTitle(""); setFiles([]); router.refresh(); } catch (e) { if (!(e instanceof Error && "status" in e)) toast.error((e as Error).message || "That didn't work. Try again."); } finally { setBusy(false); } }}>
        <Field label="What is it?"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sony WH-1000XM5 headphones" required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Detect it</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
          <Field label="Condition"><Select value={condition} onChange={(e) => setCondition(e.target.value)}>{[["new", "New"], ["like_new", "Like new"], ["good", "Good"], ["fair", "Fair"], ["poor", "Poor"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        </div>
        <Field label="What you paid" hint="Optional. Helps your agent judge a good offer."><MoneyInput cents={paid} onCents={setPaid} /></Field>
        <Field label="Photos"><input type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 12))} className="block w-full text-[14px] file:mr-3 file:h-10 file:rounded-[10px] file:border-0 file:bg-surface file:px-4 file:font-bold" /></Field>
        <Switch checked={never} onCheckedChange={setNever} label="Never sell this" description="Your agent won't suggest it, match it or show it to anyone." />
        <Button type="submit" className="w-full" loading={busy}>Add to inventory</Button>
      </form>
    </Dialog>
  );
}

function OpenToOffers({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const router = useRouter();
  const [price, setPrice] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (item) setPrice(item.attractive_offer_cents ?? (item.estimated_value_cents ? Math.round(item.estimated_value_cents * 1.1 / 500) * 500 : null)); }, [item]);
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title="Would sell for the right price" description="Other agents can see that someone has one, but not who. You only hear about it when a buyer looks able to pay your number.">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api(`/api/inventory/${item!.id}`, { method: "PATCH", body: { action: "visibility", visibility: "discoverable", attractiveOfferCents: price } }); toast.success("Other agents can now find it"); onClose(); router.refresh(); } finally { setBusy(false); } }}>
        <Field label="I'd sell it for"><MoneyInput cents={price} onCents={setPrice} required /></Field>
        <Button type="submit" className="w-full" loading={busy} disabled={!price}>Open to offers at this price</Button>
        {item?.visibility === "discoverable" && <Button type="button" variant="secondary" className="w-full" onClick={async () => { try { await api(`/api/inventory/${item.id}`, { method: "PATCH", body: { action: "visibility", visibility: "private" } }); toast.success("Private again"); onClose(); router.refresh(); } catch { /* the toast says why */ } }}>Make it private again</Button>}
      </form>
    </Dialog>
  );
}
