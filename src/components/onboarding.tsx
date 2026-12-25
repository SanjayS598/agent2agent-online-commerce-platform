"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, CreditCard, Eye, Handshake, Repeat, ShoppingBag, Sparkles, Tag, Zap } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button, Field, Input, MoneyInput, Segmented, Select, Switch } from "@/components/ui";
import { Swell } from "@/components/swell";
import { Wordmark } from "@/components/wordmark";
import { US_STATES } from "@/lib/geo";
import { ItemImage } from "@/components/app/item-image";

const STEPS = ["You", "Goals", "Interests", "Taste", "Limits", "Payment", "Delivery", "Ready"];
const LAST = STEPS.length;
const GOALS = [
  ["buy", ShoppingBag, "Buy things", "Find deals and negotiate for me"],
  ["sell", Tag, "Sell things", "Turn stuff I own into money"],
  ["trade", Repeat, "Trade up", "Swap or upgrade what I have"],
  ["browse", Sparkles, "Just browse", "Show me good finds"],
] as const;
type Cat = { slug: string; name: string };
type Product = { key: string; title: string; brand: string; category: string; image: string | null };
type Pick = { id: string; title: string; image: string | null; reason: string };

export function Onboarding({ start, name, categories, products }: { start: number; name: string; categories: Cat[]; products: Product[] }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [step, setStep] = useState(Math.min(Math.max(start + 1, 1), LAST));
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  // 1
  const [displayName, setDisplayName] = useState(name); const [city, setCity] = useState(""); const [region, setRegion] = useState("CA"); const [zip, setZip] = useState("");
  // 2
  const [goals, setGoals] = useState<string[]>(["buy"]); const [band, setBand] = useState<"under_100" | "100_500" | "500_plus">("100_500");
  // 3
  const [cats, setCats] = useState<string[]>([]); const [brands, setBrands] = useState(""); const [interests, setInterests] = useState(""); const [pickedBrands, setPickedBrands] = useState<string[]>([]);
  const inCats = (p: Product) => !cats.length || cats.includes(p.category);
  const brandSuggestions = [...new Set(products.filter(inCats).map((p) => p.brand))].slice(0, 12);
  // 4
  const [liked, setLiked] = useState<string[]>([]);
  const tasteProducts = (() => { const pool = products.filter((p) => inCats(p) && p.image); const seen = new Map<string, number>(); return pool.filter((p) => { const n = seen.get(p.category) ?? 0; seen.set(p.category, n + 1); return n < Math.max(2, Math.ceil(12 / Math.max(1, cats.length))); }).slice(0, 12); })();
  // 8
  const [picks, setPicks] = useState<Pick[] | null>(null);
  useEffect(() => { if (step === LAST && picks === null) api<{ items: Pick[]; elsewhere: Pick[] }>("/api/recs?limit=3&elsewhere=1").then((r) => setPicks([...r.items, ...r.elsewhere].slice(0, 3))).catch(() => setPicks([])); }, [step, picks]);
  // 3
  const [autonomy, setAutonomy] = useState<"scout" | "negotiate" | "autonomous">("negotiate"); const [perTx, setPerTx] = useState<number | null>(50000); const [monthly, setMonthly] = useState<number | null>(100000);
  const [autoBuy, setAutoBuy] = useState(false); const [autoSell, setAutoSell] = useState(false); const [style, setStyle] = useState<"quick" | "balanced" | "patient">("balanced");
  // 4
  const [card, setCard] = useState<string | null>(null);
  // 5
  const [local, setLocal] = useState<"either" | "local" | "shipped">("either"); const [radius, setRadius] = useState(15); const [line1, setLine1] = useState("");

  // One save at a time: a second click (or a stray submit) while a step is saving is ignored,
  // so the step can never advance twice.
  const saving = useRef(false);
  async function next(body?: Record<string, unknown>, extra?: () => Promise<void>) {
    if (saving.current) return;
    saving.current = true; setBusy(true);
    const current = step;
    try {
      if (extra) await extra();
      if (body) await api("/api/onboarding", { body: { step: current, ...body } });
      if (current >= LAST) { router.push("/home?tour=1"); router.refresh(); return; }
      setDir(1); setStep(Math.min(LAST, current + 1));
    } catch { /* toast shown */ } finally { saving.current = false; setBusy(false); }
  }
  const back = () => { setDir(-1); setStep((s) => Math.max(1, s - 1)); };

  return (
    <div className="mx-auto flex min-h-dvh max-w-[720px] flex-col px-5 py-8">
      <div className="flex items-center justify-between"><Wordmark /><span className="num text-[13px] text-muted">{Math.min(step, LAST)} of {LAST}</span></div>
      <div className="relative mt-8 h-6" role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={LAST} aria-valuenow={step}>
        <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-line" />
        <motion.span className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-bid" initial={false} animate={{ width: `${(step / LAST) * 50}%` }} transition={{ type: "spring", stiffness: 120, damping: 15 }} />
        <motion.span className="absolute right-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-ask" initial={false} animate={{ width: `${(step / LAST) * 50}%` }} transition={{ type: "spring", stiffness: 120, damping: 15 }} />
        <motion.span className="absolute left-1/2 top-1/2 size-6 rounded-full bg-ink" style={{ x: "-50%", y: "-50%" }} initial={false} animate={{ scale: step >= LAST ? 1 : 0 }} transition={{ type: "spring", bounce: 0.6, delay: 0.3 }} />
      </div>
      <div className="relative mt-12 flex-1">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div key={step} custom={dir} initial={reduce ? false : { opacity: 0, x: dir * 110, skewX: dir * -7 }} animate={{ opacity: 1, x: 0, skewX: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: dir * -110, skewX: dir * 7 }} transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}>
            {step === 1 && (
              <form onKeyDown={noEnterSubmit} onSubmit={(e) => { e.preventDefault(); next({ displayName, city, region, postalCode: zip }); }} className="space-y-5">
                <H title="Let's set up your agent" body="Your agent is an AI that buys and sells for you. Your agent deals with other people's agents, so you never message anyone yourself. First, where are you? That's how your agent finds local deals. Your exact address stays private." />
                <Field label="Your name"><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required autoComplete="name" /></Field>
                <div className="grid grid-cols-[1fr_90px_110px] gap-3">
                  <Field label="City"><Input value={city} onChange={(e) => setCity(e.target.value)} required minLength={2} autoComplete="address-level2" /></Field>
                  <Field label="State"><Select value={region} onChange={(e) => setRegion(e.target.value)}>{US_STATES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
                  <Field label="ZIP"><Input value={zip} onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))} required pattern="\d{5}" inputMode="numeric" className="num" autoComplete="postal-code" /></Field>
                </div>
                <Nav busy={busy} />
              </form>
            )}
            {step === 2 && (
              <form onKeyDown={noEnterSubmit} onSubmit={(e) => { e.preventDefault(); next({ goals, priceBand: band }); }} className="space-y-6">
                <H title="What do you want to do?" body="Pick all that fit. Your agent focuses on these first." />
                <div className="grid gap-2 sm:grid-cols-2">{GOALS.map(([v, Icon, t, b]) => { const on = goals.includes(v); return (
                  <button type="button" key={v} aria-pressed={on} onClick={() => setGoals((g) => on ? g.filter((x) => x !== v) : [...g, v])} className={cn("flex items-start gap-3 group rounded-[20px] border-2 px-5 py-4 text-left transition-[background,border,color,scale] duration-300 active:scale-[.97]", on ? "border-ink bg-ink text-white" : "border-transparent bg-surface hover:border-line-2")}>
                    <Icon className="mt-0.5 size-7 shrink-0 transition-transform duration-500 ease-[var(--ease-snap)] group-hover:-rotate-12" strokeWidth={2.5} /><span><span className="block text-[17px] font-bold">{t}</span><span className="text-[14px] opacity-80">{b}</span></span></button>); })}</div>
                <Field label="What do you usually spend on one thing?"><Segmented value={band} onChange={setBand} options={[{ value: "under_100", label: "Under $100" }, { value: "100_500", label: "$100 to $500" }, { value: "500_plus", label: "$500 or more" }]} /></Field>
                <Nav busy={busy} back={back} disabled={!goals.length} />
              </form>
            )}
            {step === 3 && (
              <form onKeyDown={noEnterSubmit} onSubmit={(e) => { e.preventDefault(); next({ categories: cats, brands: [...new Set([...pickedBrands, ...brands.split(",").map((b) => b.trim()).filter(Boolean)])], interests: interests || undefined }); }} className="space-y-6">
                <H title="What are you into?" body="Pick a few categories. Your agent also learns from everything you look at." />
                <div className="flex flex-wrap gap-2">{categories.map((c) => <Chip key={c.slug} on={cats.includes(c.slug)} onClick={() => setCats((x) => x.includes(c.slug) ? x.filter((y) => y !== c.slug) : [...x, c.slug])}>{c.name}</Chip>)}</div>
                {brandSuggestions.length > 0 && <Field label="Brands you like"><div className="flex flex-wrap gap-2">{brandSuggestions.map((b) => <Chip key={b} small on={pickedBrands.includes(b)} onClick={() => setPickedBrands((x) => x.includes(b) ? x.filter((y) => y !== b) : [...x, b])}>{b}</Chip>)}</div></Field>}
                <Field label="Other brands" hint="Optional. Separate with commas."><Input value={brands} onChange={(e) => setBrands(e.target.value)} placeholder="Patagonia, Le Creuset" /></Field>
                <Field label="Hunting for anything specific?" hint="Optional"><Input value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="A standing desk, vintage film cameras" /></Field>
                <Nav busy={busy} back={back} disabled={!cats.length} />
              </form>
            )}
            {step === 4 && (
              <form onKeyDown={noEnterSubmit} onSubmit={(e) => { e.preventDefault(); next({ likedProducts: liked }); }} className="space-y-6">
                <H title="Tap anything you'd want" body="This teaches your agent your taste. Pick as many as you like, or skip." />
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">{tasteProducts.map((p) => { const on = liked.includes(p.key); return (
                  <button type="button" key={p.key} aria-pressed={on} onClick={() => setLiked((x) => on ? x.filter((y) => y !== p.key) : [...x, p.key])} className="group text-left">
                    <span className={cn("relative block aspect-square overflow-hidden rounded-[12px] bg-surface ring-offset-2 transition-[border-radius,box-shadow] duration-500", on ? "rounded-[34px_6px_34px_6px] ring-[3px] ring-ink" : "")}>
                      <ItemImage src={p.image} title={p.title} imgClassName={cn("transition duration-300", on ? "scale-[1.04]" : "group-hover:scale-[1.03]")} />
                      <AnimatePresence>{on && <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: "spring", bounce: 0.5, duration: 0.35 }} className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-ink text-white"><Check className="size-3.5" /></motion.span>}</AnimatePresence>
                    </span>
                    <span className="mt-1.5 block truncate text-[12.5px] leading-tight">{p.title}</span>
                  </button>); })}</div>
                <Nav busy={busy} back={back} label={liked.length ? `Continue with ${liked.length}` : "Skip"} />
              </form>
            )}
            {step === 5 && (
              <form onKeyDown={noEnterSubmit} onSubmit={(e) => { e.preventDefault(); next({ autonomy, maxPerTransactionCents: perTx ?? 0, monthlyLimitCents: monthly ?? 0, autoPurchase: autoBuy, autoSale: autoSell, negotiationStyle: style }); }} className="space-y-6">
                <H title="How much should your agent do without asking?" body="Start careful. You can raise this later, and every increase asks for your password." />
                <div className="grid gap-2" role="radiogroup">{([["scout", Eye, "Scout", "Finds deals and tells you. Never negotiates."], ["negotiate", Handshake, "Negotiate", "Bargains with other agents, asks you before any deal. Recommended."], ["autonomous", Zap, "Autonomous", "Closes deals inside your limits without asking."]] as const).map(([v, Icon, t, b]) => (
                  <button type="button" role="radio" aria-checked={autonomy === v} key={v} onClick={() => setAutonomy(v)} className={cn("flex items-center gap-4 group rounded-[20px] border-2 px-5 py-4 text-left transition-[background,border,color,scale] duration-300 active:scale-[.97]", autonomy === v ? "border-ink bg-ink text-white" : "border-transparent bg-surface hover:border-line-2")}>
                    <Icon className="size-7 shrink-0 transition-transform duration-500 ease-[var(--ease-snap)] group-hover:-rotate-12" strokeWidth={2.5} /><span><span className="block text-[17px] font-bold">{t}</span><span className="text-[14px] opacity-80">{b}</span></span></button>))}</div>
                <div className="grid grid-cols-2 gap-3"><Field label="Most per purchase"><MoneyInput cents={perTx} onCents={setPerTx} /></Field><Field label="Most per month"><MoneyInput cents={monthly} onCents={setMonthly} /></Field></div>
                {autonomy === "autonomous" && <div className="divide-y divide-line border-y border-line"><Switch checked={autoBuy} onCheckedChange={setAutoBuy} label="Buy without asking" description={`Up to ${usd(perTx)} a purchase.`} /><Switch checked={autoSell} onCheckedChange={setAutoSell} label="Sell without asking" description="Never below the minimum you set per listing." /></div>}
                <Field label="Negotiating style"><Segmented value={style} onChange={setStyle} options={[{ value: "quick", label: "Close fast" }, { value: "balanced", label: "Balanced" }, { value: "patient", label: "Patient" }]} /></Field>
                <Nav busy={busy} back={back} />
              </form>
            )}
            {step === 6 && (
              <div className="space-y-5">
                <H title="Add a way to pay" body="Your agent can't spend anything until you add a card. This one is a test card, so nothing is charged." />
                {card ? <div className="flex items-center gap-3 rounded-[14px] bg-ink px-5 py-4 text-white"><CreditCard className="size-5" /><span className="num flex-1">Visa •••• 4242</span><Check className="size-5" /></div>
                  : <Button variant="secondary" size="lg" className="w-full" loading={busy} onClick={async () => { setBusy(true); try { const r = await api<{ paymentMethodId: string }>("/api/wallet/payment-methods", { body: { kind: "sandbox", behavior: "success", makeDefault: true } }); setCard(r.paymentMethodId); toast.success("Test card added"); } finally { setBusy(false); } }}><CreditCard className="size-4" />Add test card 4242</Button>}
                <Nav busy={busy} back={back} onNext={() => next({})} label={card ? "Continue" : "Skip for now"} />
              </div>
            )}
            {step === 7 && (
              <form onKeyDown={noEnterSubmit} onSubmit={(e) => { e.preventDefault(); next({ localPreference: local, pickupRadiusMiles: radius, carriers: [] }, line1 ? async () => { await api("/api/addresses", { body: { kind: "shipping", label: "Home", name: displayName || name, line1, city: city || "City", region, postalCode: zip || "94103", isDefault: true } }); } : undefined); }} className="space-y-5">
                <H title="How do you like to get things?" body="Pickup is faster and free. Shipping reaches more sellers. Your agent weighs both." />
                <Field label="Prefer"><Segmented value={local} onChange={setLocal} options={[{ value: "either", label: "Either" }, { value: "local", label: "Local pickup" }, { value: "shipped", label: "Shipping" }]} /></Field>
                <Field label={`Pickup within ${radius} miles`}><input type="range" min={1} max={100} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-ink" /></Field>
                <Field label="Delivery street address" hint={`Optional. ${city ? `${city}, ${region} ${zip}` : "City and ZIP from the first step"}. Shared only after a deal is paid.`}><Input value={line1} onChange={(e) => setLine1(e.target.value)} autoComplete="address-line1" placeholder="123 Market St" /></Field>
                <Nav busy={busy} back={back} />
              </form>
            )}
            {step === 8 && (
              <div className="space-y-6">
                <motion.div initial={{ scale: 0, rotate: -120 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", bounce: 0.55, delay: 0.2 }} className="grid size-16 place-items-center rounded-[18px] bg-ink text-white"><Check className="size-7" /></motion.div>
                <H title="Your agent is ready" body="Your agent has already started looking, here and on other marketplaces." />
                {picks === null ? <div className="grid grid-cols-3 gap-2.5">{[0, 1, 2].map((i) => <div key={i} className="skeleton aspect-square rounded-[12px]" />)}</div>
                  : picks.length > 0 && <div className="grid grid-cols-3 gap-2.5">{picks.map((r, i) => (
                    <motion.div key={r.id} initial={{ opacity: 0, x: (i - 1) * 140 }} animate={{ opacity: 1, x: 0 }} transition={{ type: "spring", bounce: 0.3, delay: 0.25 + i * 0.07 }}>
                      <div className="aspect-square overflow-hidden rounded-[12px] bg-surface"><ItemImage src={r.image} title={r.title} /></div>
                      <p className="mt-1.5 truncate text-[12.5px] font-medium">{r.title}</p><p className="truncate text-[12px] text-muted">{r.reason}</p>
                    </motion.div>))}</div>}
                <p className="text-[14px] text-ink-2">Next, a quick 30-second tour of your home screen.</p>
                <Button size="lg" className="w-full" loading={busy} onClick={() => next({})}>Show me around</Button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
function noEnterSubmit(e: React.KeyboardEvent<HTMLFormElement>) {
  const t = e.target as HTMLElement;
  if (e.key === "Enter" && t.tagName === "INPUT") e.preventDefault();
}
function H({ title, body }: { title: string; body: string }) { return <div className="mb-2"><h1 className="display text-[34px] sm:text-[44px]"><Swell text={title} /></h1><p className="mt-3 text-[15.5px] leading-relaxed text-ink-2">{body}</p></div>; }
function Nav({ busy, back, onNext, label = "Continue", disabled }: { busy: boolean; back?: () => void; onNext?: () => void; label?: string; disabled?: boolean }) {
  return <div className="flex items-center gap-2 pt-4">{back && <Button type="button" variant="ghost" onClick={back}>Back</Button>}<Button type={onNext ? "button" : "submit"} onClick={onNext} size="lg" className="ml-auto min-w-36" loading={busy} disabled={disabled}>{label}</Button></div>;
}
function Chip({ on, onClick, children, small }: { on: boolean; onClick: () => void; children: React.ReactNode; small?: boolean }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cn("inline-flex items-center gap-1.5 rounded-full border-2 font-semibold transition-[background,border,color,scale] duration-300 active:scale-90", small ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-[14px]", on ? "border-ink bg-ink text-white" : "border-line-2 hover:border-ink")}>{on && <Check className="size-3.5" />}{children}</button>;
}
