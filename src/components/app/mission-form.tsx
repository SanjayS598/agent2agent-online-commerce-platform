"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, Repeat2, Search, Timer } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button, Field, Input, MoneyInput, Select, Segmented, Textarea } from "@/components/ui";

type Kind = "buy" | "upgrade" | "trade" | "liquidate";
type Product = { key: string; title: string; refCents: number };
type Owned = { id: string; title: string; product_key: string | null; estimated_value_cents: number | null };

const KINDS: { kind: Kind; title: string; body: string; icon: typeof Search }[] = [
  { kind: "buy", title: "Buy something", body: "Find it, negotiate, buy inside your limit.", icon: Search },
  { kind: "upgrade", title: "Upgrade", body: "Buy the new one, sell the old one.", icon: Repeat2 },
  { kind: "trade", title: "Trade", body: "Swap something you own, cash optional.", icon: ArrowLeftRight },
  { kind: "liquidate", title: "Clear out", body: "Sell a set of things before a date.", icon: Timer },
];

export function MissionForm({ products, owned, initial }: { products: Product[]; owned: Owned[]; initial: { kind?: Kind; title?: string; productKey?: string; item?: string } }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(initial.kind ?? "buy");
  const [busy, setBusy] = useState(false);
  // buy
  const [title, setTitle] = useState(initial.title ?? "");
  const match = useMemo(() => { const t = title.toLowerCase().trim(); return t.length < 3 ? null : products.find((p) => p.title.toLowerCase() === t) ?? products.find((p) => p.title.toLowerCase().includes(t)) ?? null; }, [title, products]);
  const [productKey, setProductKey] = useState<string | null>(initial.productKey ?? null);
  const picked = products.find((p) => p.key === productKey) ?? null;
  const [max, setMax] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [minCondition, setMinCondition] = useState("good");
  const [delivery, setDelivery] = useState<"either" | "ship" | "pickup">("either");
  const [radius, setRadius] = useState(25);
  const [days, setDays] = useState("14");
  const [strategy, setStrategy] = useState<"quick" | "balanced" | "patient">("balanced");
  const [instruction, setInstruction] = useState("");
  // upgrade / trade / liquidate
  const [currentId, setCurrentId] = useState(initial.item ?? owned[0]?.id ?? "");
  const [targetTitle, setTargetTitle] = useState("");
  const [maxNet, setMaxNet] = useState<number | null>(null);
  const [maxCash, setMaxCash] = useState<number | null>(0);
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [deadline, setDeadline] = useState(() => new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10));
  const [goal, setGoal] = useState<"max" | "fast">("max");

  const pick = (p: Product) => { setProductKey(p.key); setTitle(p.title); if (!max) { setMax(Math.round(p.refCents * 1.05 / 500) * 500); setTarget(Math.round(p.refCents * 0.9 / 500) * 500); } };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    let body: Record<string, unknown>;
    const cur = owned.find((o) => o.id === currentId);
    if (kind === "buy") {
      if (!max) return toast.error("Set the most you'd pay, all-in.");
      body = { kind, title, productKey, maxTotalCents: max, targetCents: target, minCondition, delivery, radiusMiles: delivery === "ship" ? null : radius, strategy, instruction: instruction || undefined, expiresAt: days === "0" ? null : new Date(Date.now() + Number(days) * 864e5).toISOString() };
    } else if (kind === "upgrade") {
      if (!cur || !maxNet) return toast.error("Pick what you have and the most you'd spend after selling it.");
      const tk = products.find((p) => p.title.toLowerCase() === targetTitle.toLowerCase())?.key ?? null;
      body = { kind, currentItemId: cur.id, currentTitle: cur.title, currentProductKey: cur.product_key, targetTitle, targetProductKey: tk, maxNetCents: maxNet, requireReplacementFirst: true };
    } else if (kind === "trade") {
      if (!cur) return toast.error("Pick what you'd give.");
      body = { kind, giveItemId: cur.id, wantTitle: targetTitle, wantProductKey: products.find((p) => p.title.toLowerCase() === targetTitle.toLowerCase())?.key ?? null, maxCashCents: maxCash ?? 0, instruction: instruction || undefined };
    } else {
      body = { kind, deadlineAt: new Date(deadline + "T23:59:00").toISOString(), itemIds: itemIds.length ? itemIds : undefined, goal, instruction: instruction || undefined };
    }
    setBusy(true);
    try { const r = await api<{ missionId: string }>("/api/missions", { body }); toast.success("Mission started"); router.push(`/missions/${r.missionId}`); }
    catch { setBusy(false); }
  }

  const cur = owned.find((o) => o.id === currentId);
  return (
    <form onSubmit={submit} className="space-y-8">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {KINDS.map((k) => (
          <button type="button" key={k.kind} onClick={() => setKind(k.kind)} className={cn("relative rounded-[14px] border p-4 text-left transition-colors", kind === k.kind ? "border-ink" : "border-line hover:border-line-2")}>
            {kind === k.kind && <motion.span layoutId="kind-ring" className="absolute inset-0 rounded-[14px] ring-2 ring-ink" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
            <k.icon className="mb-3 size-5" />
            <p className="text-[14.5px] font-semibold">{k.title}</p>
            <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{k.body}</p>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={kind} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }} className="max-w-[640px] space-y-5">
          {kind === "buy" && (
            <>
              <Field label="What are you looking for?">
                <Input value={title} onChange={(e) => { setTitle(e.target.value); setProductKey(null); }} placeholder="PlayStation 5, Aeron chair size B…" required minLength={2} />
                {match && !picked && <button type="button" onClick={() => pick(match)} className="mt-2 inline-flex items-center gap-2 rounded-full bg-bid-soft px-3 py-1 text-[13px] font-medium text-bid">Use {match.title}, usually about {usd(match.refCents)}</button>}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Most you'd pay" hint="All-in: price, shipping and tax"><MoneyInput cents={max} onCents={setMax} required /></Field>
                <Field label="Hoping for" hint="Your agent opens below this"><MoneyInput cents={target} onCents={setTarget} /></Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Condition, at least"><Select value={minCondition} onChange={(e) => setMinCondition(e.target.value)}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option></Select></Field>
                <Field label="Keep looking for"><Select value={days} onChange={(e) => setDays(e.target.value)}><option value="3">3 days</option><option value="7">A week</option><option value="14">Two weeks</option><option value="30">A month</option><option value="0">Until I stop it</option></Select></Field>
              </div>
              <Field label="Delivery"><Segmented value={delivery} onChange={setDelivery} options={[{ value: "either", label: "Either" }, { value: "ship", label: "Shipped" }, { value: "pickup", label: "Pickup" }]} /></Field>
              {delivery !== "ship" && <Field label={`Pickup within ${radius} miles`}><input type="range" min={2} max={100} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-ink" /></Field>}
              <Field label="Negotiating style"><Segmented value={strategy} onChange={setStrategy} options={[{ value: "quick", label: "Close fast" }, { value: "balanced", label: "Balanced" }, { value: "patient", label: "Patient" }]} /></Field>
            </>
          )}
          {(kind === "upgrade" || kind === "trade") && (
            <>
              <Field label={kind === "upgrade" ? "What you have now" : "What you'd give"}>
                {owned.length ? <Select value={currentId} onChange={(e) => setCurrentId(e.target.value)}>{owned.map((o) => <option key={o.id} value={o.id}>{o.title}{o.estimated_value_cents ? `, worth about ${usd(o.estimated_value_cents)}` : ""}</option>)}</Select>
                  : <p className="rounded-[10px] bg-surface px-3 py-2.5 text-[13.5px] text-muted">Add the item to your inventory first.</p>}
              </Field>
              <Field label={kind === "upgrade" ? "What you want instead" : "What you want for it"}>
                <Input value={targetTitle} onChange={(e) => setTargetTitle(e.target.value)} list="catalog" required minLength={2} placeholder="iPhone 17 Pro" />
                <datalist id="catalog">{products.map((p) => <option key={p.key} value={p.title} />)}</datalist>
              </Field>
              {kind === "upgrade" ? (
                <Field label="Most you'd spend after selling yours" hint={cur?.estimated_value_cents ? `Yours should sell for about ${usd(cur.estimated_value_cents)}.` : undefined}><MoneyInput cents={maxNet} onCents={setMaxNet} required /></Field>
              ) : (
                <Field label="Cash you'd add on top, at most" hint="Zero for an even swap."><MoneyInput cents={maxCash} onCents={setMaxCash} /></Field>
              )}
              {kind === "upgrade" && <p className="rounded-[12px] bg-surface px-4 py-3 text-[13.5px] leading-relaxed text-ink-2">Your agent buys the replacement first and sells your current one only after the new one arrives, so you&apos;re never without it.</p>}
            </>
          )}
          {kind === "liquidate" && (
            <>
              <Field label="Sell everything by"><Input type="date" value={deadline} min={new Date(Date.now() + 864e5).toISOString().slice(0, 10)} onChange={(e) => setDeadline(e.target.value)} required /></Field>
              <Field label="Which items" hint="Leave all unchecked to include everything in your inventory.">
                <div className="max-h-64 divide-y divide-line overflow-auto rounded-[12px] border border-line">
                  {owned.map((o) => (
                    <label key={o.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[14px]">
                      <input type="checkbox" className="size-4 accent-ink" checked={itemIds.includes(o.id)} onChange={(e) => setItemIds((s) => e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id))} />
                      <span className="flex-1">{o.title}</span><span className="num text-muted">{usd(o.estimated_value_cents)}</span>
                    </label>
                  ))}
                </div>
              </Field>
              <Field label="Priority"><Segmented value={goal} onChange={setGoal} options={[{ value: "max", label: "Best prices" }, { value: "fast", label: "Sell it all" }]} /></Field>
              <p className="rounded-[12px] bg-surface px-4 py-3 text-[13.5px] leading-relaxed text-ink-2">Your agent lists each item and lowers prices on a schedule as the date gets closer. It never goes below the minimums it shows you first.</p>
            </>
          )}
          {kind !== "upgrade" && <Field label="Anything else your agent should know" hint="Optional"><Textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={1000} className="min-h-20" placeholder={kind === "buy" ? "Must include the original box. Prefer sellers with good ratings." : ""} /></Field>}
          <Button type="submit" size="lg" loading={busy} disabled={(kind === "upgrade" || kind === "trade") && !owned.length}>Start mission</Button>
        </motion.div>
      </AnimatePresence>
    </form>
  );
}
