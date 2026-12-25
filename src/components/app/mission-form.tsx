"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, Layers, Repeat2, Search } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import type { SpecQuestion } from "@/lib/catalog";
import { useStepUp } from "@/components/settings/step-up";
import { Button, Field, Input, MoneyInput, Select, Segmented, Switch, Textarea } from "@/components/ui";
import { Reveal } from "./selling-terms";
import { PlaceInput } from "./place-input";

type Kind = "buy" | "upgrade" | "trade" | "liquidate";
type Product = { key: string; title: string; refCents: number; category: string };
type Owned = { id: string; title: string; product_key: string | null; estimated_value_cents: number | null };
type Mine = { id: string; title: string; price_cents: number };
export type BuyStrategy = "aggressive" | "balanced" | "quick" | "patient" | "deadline" | "fixed";

const KINDS: { kind: Kind; title: string; body: string; icon: typeof Search }[] = [
  { kind: "buy", title: "Buy", body: "Find it, haggle, get the best one.", icon: Search },
  { kind: "upgrade", title: "Upgrade", body: "New one in, old one sold.", icon: Repeat2 },
  { kind: "trade", title: "Trade", body: "Swap something you own.", icon: ArrowLeftRight },
  { kind: "liquidate", title: "Sell several", body: "A group of listings, one deadline.", icon: Layers },
];
const STYLE: { value: BuyStrategy; label: string; body: string }[] = [
  { value: "aggressive", label: "Aggressive", body: "Opens low and pushes hard. May lose some sellers." }, { value: "balanced", label: "Balanced", body: "Fair opening, steady steps." }, { value: "quick", label: "Fast", body: "Closes the first good deal." },
  { value: "patient", label: "Patient", body: "Waits for the right price." }, { value: "deadline", label: "Deadline", body: "Pays closer to your limit as time runs out." }, { value: "fixed", label: "Fixed price", body: "One offer at your target. No haggling." },
];
const names = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 8);

export function MissionForm({ products, categories, owned, listings, pro, home, initial }: { home: string | null; products: Product[]; categories: { slug: string; name: string; questions: SpecQuestion[] }[]; owned: Owned[]; listings: Mine[]; pro: boolean; initial: { near?: string; miles?: number; kind?: Kind; title?: string; productKey?: string; item?: string; deadline?: string } }) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [kind, setKind] = useState<Kind>(initial.kind ?? "buy");
  const [busy, setBusy] = useState(false);
  const start = products.find((p) => p.key === initial.productKey);
  const [b, setB] = useState({
    title: initial.title ?? start?.title ?? "", productKey: start?.key ?? null as string | null, category: start?.category ?? "", max: null as number | null, target: null as number | null, minCondition: "good", delivery: "either" as "either" | "ship" | "pickup", radius: initial.miles ?? 25, near: initial.near ?? null as string | null, days: "14",
    strategy: "balanced" as BuyStrategy, autonomy: "" as "" | "scout" | "negotiate" | "autonomous", brands: "", alternatives: "", rep: "0", returns: false, share: false, instruction: "",
  });
  const up = (p: Partial<typeof b>) => setB((s) => ({ ...s, ...p }));
  const [req, setReq] = useState<Record<string, string>>({}), [must, setMust] = useState<Record<string, boolean>>({});
  const [more, setMore] = useState(false);
  const match = useMemo(() => { const t = b.title.toLowerCase().trim(); return t.length < 3 || b.productKey ? null : products.find((p) => p.title.toLowerCase().includes(t)) ?? null; }, [b.title, b.productKey, products]);
  const specs = (categories.find((c) => c.slug === b.category)?.questions ?? []).filter((q) => !["issues", "accessories", "model_year"].includes(q.key));

  const [currentId, setCurrentId] = useState(initial.item ?? owned[0]?.id ?? "");
  const [want, setWant] = useState(initial.kind === "upgrade" ? initial.title ?? "" : ""), [net, setNet] = useState<number | null>(null), [upfront, setUpfront] = useState<number | null>(null), [cash, setCash] = useState<number | null>(0);
  const [first, setFirst] = useState(true), [uncertain, setUncertain] = useState(false), [when, setWhen] = useState<"now" | "affordable" | "interval">("now"), [months, setMonths] = useState("24");
  const [ids, setIds] = useState<string[]>(listings.map((l) => l.id)), [deadline, setDeadline] = useState(initial.deadline ?? new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10));
  const [minTotal, setMinTotal] = useState<number | null>(null), [reduce, setReduce] = useState(false), [cut, setCut] = useState("25"), [note, setNote] = useState("");
  const cur = owned.find((o) => o.id === currentId);
  const keyOf = (t: string) => products.find((p) => p.title.toLowerCase() === t.toLowerCase())?.key ?? null;
  const sum = listings.filter((l) => ids.includes(l.id)).reduce((s, l) => s + l.price_cents, 0);

  function body(): Record<string, unknown> | string {
    if (kind === "buy") {
      if (!b.max) return "Set the most you'd pay, all-in.";
      if (b.target && b.target > b.max) return "What you're hoping for can't be above your limit.";
      if (b.strategy === "deadline" && b.days === "0") return "A deadline strategy needs an end date.";
      const pick = (on: boolean) => Object.fromEntries(Object.entries(req).filter(([k, v]) => v.trim() && !!must[k] === on).map(([k, v]) => [k, specs.find((q) => q.key === k)?.kind === "number" && Number.isFinite(+v) ? +v : v.trim()]));
      return { kind, title: b.title, productKey: b.productKey, category: b.category || null, maxTotalCents: b.max, targetCents: b.target, minCondition: b.minCondition, delivery: b.delivery, radiusMiles: b.delivery === "ship" ? null : b.radius, near: b.delivery === "ship" ? null : b.near, strategy: b.strategy, autonomy: b.autonomy || null,
        requiredSpecs: pick(true), preferredSpecs: pick(false), brands: names(b.brands), alternatives: names(b.alternatives), minSellerReputation: +b.rep, returnsRequired: b.returns, shareIndicativeBudget: b.share, instruction: b.instruction || undefined, expiresAt: b.days === "0" ? null : new Date(Date.now() + +b.days * 864e5).toISOString() };
    }
    if (kind === "upgrade") {
      if (!cur || net === null) return "Pick what you have and the most you'd spend after selling it.";
      return { kind, currentItemId: cur.id, currentTitle: cur.title, currentProductKey: cur.product_key, targetTitle: want, targetProductKey: keyOf(want), maxNetCents: net, maxUpfrontCents: upfront, requireReplacementFirst: first, allowUncertainProceeds: uncertain };
    }
    if (kind === "trade") return cur ? { kind, giveItemId: cur.id, wantTitle: want, wantProductKey: keyOf(want), maxCashCents: cash ?? 0, instruction: note || undefined } : "Pick what you'd give.";
    if (!ids.length) return "Choose at least one listing.";
    return { kind, listingIds: ids, deadlineAt: new Date(`${deadline}T23:59:00`).toISOString(), minTotalCents: minTotal, allowAutoReduce: reduce, maxReductionPct: +cut };
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const x = body(); if (typeof x === "string") return toast.error(x);
    setBusy(true);
    try {
      if (kind === "upgrade" && when !== "now") {
        await api("/api/upgrade-plans", { body: { itemId: cur!.id, currentTitle: cur!.title, targetTitle: want, mode: when, everyMonths: when === "interval" ? +months : null, maxNetCents: net } });
        toast.success("Your agent is watching for the right moment"); router.push("/missions"); return;
      }
      const r = await stepUp((password) => api<{ missionId: string; needsListing?: boolean }>("/api/missions", { quiet: true, body: { ...x, ...(password ? { password } : {}) } }), "This mission gives your agent more independence than your usual setting.");
      if (r.needsListing) { toast.success("Buying side started. Now list the one you have."); router.push(`/listings/new?item=${cur!.id}&mission=${r.missionId}`); }
      else { toast.success("Mission started"); router.push(`/missions/${r.missionId}`); }
    } catch (err) {
      setBusy(false);
      const c = err instanceof ApiError ? err.code : "";
      if (c === "canceled") return;
      toast.error((err as Error).message, c === "pro_required" || c === "mission_limit" ? { action: { label: "See Pro", onClick: () => router.push("/pro") } } : undefined);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-10">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="radiogroup" aria-label="Kind of mission">
        {KINDS.map((k) => { const on = kind === k.kind; return (
          <button type="button" role="radio" aria-checked={on} key={k.kind} onClick={() => setKind(k.kind)} className={cn("group relative rounded-[14px] p-5 text-left transition-colors", on ? "text-white" : "bg-surface hover:bg-line")}>
            {on && <motion.span layoutId="kind" className="absolute inset-0 rounded-[14px] bg-ink" transition={{ type: "spring", bounce: 0.3, duration: 0.55 }} />}
            <span className="relative block"><k.icon className="lean mb-5 size-7" strokeWidth={2.6} /><span className="wide block text-[20px] font-bold leading-tight">{k.title}</span><span className={cn("mt-1 block text-[13.5px] leading-snug", on ? "text-white/75" : "text-ink-2")}>{k.body}</span></span>
          </button>); })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={kind} initial={{ opacity: 0, x: 60, skewX: -3 }} animate={{ opacity: 1, x: 0, skewX: 0 }} exit={{ opacity: 0, x: -60, transition: { duration: 0.14 } }} transition={{ type: "spring", stiffness: 260, damping: 26 }} className="max-w-[720px] space-y-6">
          {kind === "buy" && <>
            <Field label="What are you looking for?"><Input value={b.title} onChange={(e) => up({ title: e.target.value, productKey: null })} placeholder="PlayStation 5, or a comfortable office chair" required minLength={2} maxLength={120} className="h-14 text-[19px]" /></Field>
            <Reveal show={!!match}><button type="button" onClick={() => match && up({ productKey: match.key, title: match.title, category: match.category, ...(b.max ? {} : { max: Math.round(match.refCents * 1.05 / 500) * 500, target: Math.round(match.refCents * 0.9 / 500) * 500 }) })} className="rounded-full bg-bid px-4 py-2 text-[14px] font-bold text-white">Exactly the {match?.title}, usually about {usd(match?.refCents)}</button></Reveal>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="The most you'd pay" hint="All-in: price, shipping and tax. A hard limit."><MoneyInput cents={b.max} onCents={(max) => up({ max })} required /></Field>
              <Field label="What you're hoping for" hint="Your agent opens below this. Never shown to sellers."><MoneyInput cents={b.target} onCents={(target) => up({ target })} /></Field>
              <Field label="Condition, at least"><Select value={b.minCondition} onChange={(e) => up({ minCondition: e.target.value })}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option></Select></Field>
              <Field label="Keep looking for"><Select value={b.days} onChange={(e) => up({ days: e.target.value })}><option value="3">3 days</option><option value="7">A week</option><option value="14">Two weeks</option><option value="30">A month</option><option value="90">Three months</option><option value="0">Until I stop it</option></Select></Field>
            </div>
            <Field label="How it reaches you"><Segmented value={b.delivery} onChange={(delivery) => up({ delivery })} options={[{ value: "either", label: "Either way" }, { value: "ship", label: "Shipped" }, { value: "pickup", label: "Pickup" }]} /></Field>
            <Reveal show={b.delivery !== "ship"}><div className="mb-4 max-w-[340px]"><p className="mb-1.5 text-[14px] font-semibold">Pick up near</p><PlaceInput value={b.near} home={home} onPick={(near) => up({ near })} label="Pick up near" /></div><Field label={`Within ${b.radius} miles`}><input type="range" min={2} max={100} value={b.radius} onChange={(e) => up({ radius: +e.target.value })} className="w-full accent-bid" /></Field></Reveal>
            <div>
              <p className="mb-2 text-[13.5px] font-semibold">How your agent negotiates</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Negotiation style">{STYLE.map((s) => { const on = b.strategy === s.value; return <button key={s.value} type="button" role="radio" aria-checked={on} onClick={() => up({ strategy: s.value })} className={cn("rounded-[16px] p-4 flex flex-col justify-start text-left transition-[background,color,border-radius] duration-300", on ? "rounded-[30px_14px_30px_14px] bg-bid text-white" : "bg-surface hover:bg-line")}><span className="block text-[15px] font-bold">{s.label}</span><span className={cn("mt-1 block text-[12.5px] leading-snug", on ? "text-white/85" : "text-ink-2")}>{s.body}</span></button>; })}</div>
            </div>
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="text-[15px] font-bold"><span className="meet-line">{more ? "Fewer options" : "Brands, specs, seller rating and permissions"}</span></button>
            <Reveal show={more}><div className="space-y-5 rounded-[var(--radius-panel)] bg-surface p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Category"><Select value={b.category} onChange={(e) => { up({ category: e.target.value }); setReq({}); setMust({}); }}><option value="">Any</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></Field>
                <Field label="Only these brands" hint="Separate with commas"><Input value={b.brands} onChange={(e) => up({ brands: e.target.value })} /></Field>
                <Field label="Would also accept" hint="Other models, separated by commas"><Input value={b.alternatives} onChange={(e) => up({ alternatives: e.target.value })} /></Field>
                <Field label="Seller rating, at least"><Select value={b.rep} onChange={(e) => up({ rep: e.target.value })}><option value="0">Any</option><option value="3">3.0</option><option value="4">4.0</option><option value="4.5">4.5</option></Select></Field>
              </div>
              {specs.length > 0 && <div className="space-y-2"><p className="text-[13.5px] font-semibold">Specs</p>{specs.map((q) => <div key={q.key} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_1fr_auto]"><span className="col-span-2 text-[14px] font-medium sm:col-span-1">{q.ask}</span><Input value={req[q.key] ?? ""} aria-label={q.ask} onChange={(e) => setReq({ ...req, [q.key]: e.target.value })} /><button type="button" aria-pressed={!!must[q.key]} onClick={() => setMust({ ...must, [q.key]: !must[q.key] })} className={cn("h-11 w-[92px] rounded-[10px] text-[13px] font-bold transition-colors", must[q.key] ? "bg-ink text-white" : "bg-paper text-ink-2")}>{must[q.key] ? "Must have" : "Nice to have"}</button></div>)}</div>}
              <Field label="What your agent may do without asking"><Select value={b.autonomy} onChange={(e) => up({ autonomy: e.target.value as typeof b.autonomy })}><option value="">Follow my usual setting</option><option value="scout">Scout: only show me what's out there</option><option value="negotiate">Negotiate: ask me before buying</option><option value="autonomous">Autonomous: buy inside my limits</option></Select></Field>
              <div className="divide-y-2 divide-line"><Switch checked={b.returns} onCheckedChange={(returns) => up({ returns })} label="Only sellers who take returns" /><Switch checked={b.share} onCheckedChange={(share) => up({ share })} label="Let owners see a rough budget" description="People who own one, but haven't listed it, may see an approximate range. Never your exact limit." /></div>
            </div></Reveal>
            <Field label="Anything else your agent should know"><Textarea value={b.instruction} onChange={(e) => up({ instruction: e.target.value })} maxLength={1000} className="min-h-20" placeholder="Must include the original box" /></Field>
          </>}

          {(kind === "upgrade" || kind === "trade") && <>
            <Field label={kind === "upgrade" ? "What you have now" : "What you'd give"}>{owned.length ? <Select value={currentId} onChange={(e) => setCurrentId(e.target.value)}>{owned.map((o) => <option key={o.id} value={o.id}>{o.title}{o.estimated_value_cents ? `, worth about ${usd(o.estimated_value_cents)}` : ""}</option>)}</Select> : <span className="block rounded-[14px] bg-surface px-4 py-3 text-[14.5px]">Nothing in your inventory yet. <Link href="/inventory" className="font-bold underline">Add it first</Link></span>}</Field>
            <Field label={kind === "upgrade" ? "What you want instead" : "What you want for it"}><Input value={want} onChange={(e) => setWant(e.target.value)} list="catalog" required minLength={2} maxLength={120} placeholder="iPhone 17 Pro" /></Field>
            <datalist id="catalog">{products.map((p) => <option key={p.key} value={p.title} />)}</datalist>
            {kind === "trade" ? <><Field label="Cash you'd add, at most" hint="Zero for an even swap"><MoneyInput cents={cash} onCents={setCash} /></Field><Field label="Anything your agent should know"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="min-h-20" /></Field></> : <>
              <Field label="When"><Segmented value={when} onChange={setWhen} options={[{ value: "now", label: "Now" }, { value: "affordable", label: "When I can afford it" }, { value: "interval", label: "On a schedule" }]} /></Field>
              <Reveal show={when === "interval"}><Field label="Every" className="max-w-[240px]"><Select value={months} onChange={(e) => setMonths(e.target.value)}><option value="12">Year</option><option value="24">Two years</option><option value="36">Three years</option></Select></Field></Reveal>
              <Reveal show={when !== "now"}><p className="rounded-[16px] bg-surface px-4 py-3 text-[14px] font-medium">Your agent watches prices and tells you when the upgrade costs less than your number. Your agent asks before starting. {!pro && <Link href="/pro" className="font-bold underline">Part of Pro</Link>}</p></Reveal>
              <Field label="The most it should cost you in the end" hint={`What you pay for the new one, minus what you get for the old one.${cur?.estimated_value_cents ? ` Yours is worth about ${usd(cur.estimated_value_cents)}.` : ""}`}><MoneyInput cents={net} onCents={setNet} required /></Field>
              <Reveal show={when === "now"}><div className="space-y-5">
                <Field label="The most to pay before yours sells" hint="Leave empty to use the number above"><MoneyInput cents={upfront} onCents={setUpfront} /></Field>
                <div className="divide-y-2 divide-line border-y-2 border-line"><Switch checked={first} onCheckedChange={setFirst} label="Get the new one before selling mine" description="You're never without one." /><Switch checked={uncertain} onCheckedChange={setUncertain} label="Count on an estimated sale" description="Off: your agent only counts money from a sale that's agreed. On: your agent may count the estimate, so you could end up over budget if yours sells for less." /></div>
              </div></Reveal>
            </>}
          </>}

          {kind === "liquidate" && (!pro ? <div className="rounded-[var(--radius-panel)] bg-ink p-8 text-white"><p className="wide text-[26px] font-bold leading-tight">Selling as a group is part of Pro.</p><p className="mt-2 max-w-[52ch] text-[15px] text-white/80">Set one deadline and one total for a set of listings, and your agent works them together. You can still sell each one by itself for free.</p><div className="mt-5 flex gap-2"><Button href="/pro" className="bg-white text-ink hover:text-white">See Pro</Button></div></div>
            : !listings.length ? <div className="rounded-[var(--radius-panel)] bg-surface p-6"><p className="wide text-[22px] font-bold">Create the listings first.</p><p className="mt-1 text-[14.5px] text-ink-2">Your agent groups listings you&apos;ve written. Your agent never writes them for you.</p><Button href="/listings/new" className="mt-4">New listing</Button></div>
            : <>
              <Field label="Which listings"><div className="snap overflow-hidden rounded-[14px] bg-surface p-1.5">{listings.map((l) => { const on = ids.includes(l.id); return <label key={l.id} className={cn("flex cursor-pointer items-center gap-3 rounded-[14px] px-4 py-3 text-[15px] font-semibold transition-colors", on ? "bg-ink text-white" : "text-ink-2")}><input type="checkbox" className="size-5 accent-ask" checked={on} onChange={() => setIds(on ? ids.filter((x) => x !== l.id) : [...ids, l.id])} /><span className="flex-1">{l.title}</span><span className="num">{usd(l.price_cents)}</span></label>; })}</div></Field>
              <div className="grid gap-3 sm:grid-cols-2"><Field label="Sell everything by"><Input type="date" value={deadline} min={new Date(Date.now() + 864e5).toISOString().slice(0, 10)} onChange={(e) => setDeadline(e.target.value)} required /></Field><Field label="Least for the whole group" hint={`Asking ${usd(sum)} together`}><MoneyInput cents={minTotal} onCents={setMinTotal} /></Field></div>
              <Switch checked={reduce} onCheckedChange={setReduce} label="Lower prices as the date gets close" description="Never below the minimum on each listing." />
              <Reveal show={reduce}><Field label="At most" className="max-w-[200px]"><Select value={cut} onChange={(e) => setCut(e.target.value)}>{[10, 15, 25, 35, 50].map((v) => <option key={v} value={v}>{v}% off</option>)}</Select></Field></Reveal>
            </>)}
          {!(kind === "liquidate" && (!pro || !listings.length)) && <Button type="submit" size="lg" loading={busy} disabled={(kind === "upgrade" || kind === "trade") && !owned.length}>{kind === "upgrade" && when !== "now" ? "Start watching" : "Start mission"}</Button>}
        </motion.div>
      </AnimatePresence>
    </form>
  );
}
