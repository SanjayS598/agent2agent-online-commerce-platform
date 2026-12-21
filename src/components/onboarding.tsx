"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Check, CreditCard, Eye, Handshake, Zap } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { Button, Field, Input, MoneyInput, Segmented, Select, Switch } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";
import { US_STATES } from "@/lib/geo";

const STEPS = ["You", "Interests", "Limits", "Payment", "Delivery", "Ready"];
type Cat = { slug: string; name: string };

export function Onboarding({ start, name, categories }: { start: number; name: string; categories: Cat[] }) {
  const router = useRouter();
  const [step, setStep] = useState(Math.min(Math.max(start + 1, 1), 6));
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  // 1
  const [displayName, setDisplayName] = useState(name); const [city, setCity] = useState(""); const [region, setRegion] = useState("CA"); const [zip, setZip] = useState("");
  // 2
  const [cats, setCats] = useState<string[]>([]); const [brands, setBrands] = useState(""); const [interests, setInterests] = useState("");
  // 3
  const [autonomy, setAutonomy] = useState<"scout" | "negotiate" | "autonomous">("negotiate"); const [perTx, setPerTx] = useState<number | null>(50000); const [monthly, setMonthly] = useState<number | null>(100000);
  const [autoBuy, setAutoBuy] = useState(false); const [autoSell, setAutoSell] = useState(false); const [style, setStyle] = useState<"quick" | "balanced" | "patient">("balanced");
  // 4
  const [card, setCard] = useState<string | null>(null);
  // 5
  const [local, setLocal] = useState<"either" | "local" | "shipped">("either"); const [radius, setRadius] = useState(15); const [line1, setLine1] = useState("");

  async function next(body?: Record<string, unknown>, extra?: () => Promise<void>) {
    setBusy(true);
    try {
      if (extra) await extra();
      if (body) await api("/api/onboarding", { body: { step, ...body } });
      if (step === 6) { router.push("/home"); router.refresh(); return; }
      setDir(1); setStep((s) => s + 1);
    } catch { /* toast shown */ } finally { setBusy(false); }
  }
  const back = () => { setDir(-1); setStep((s) => Math.max(1, s - 1)); };

  return (
    <div className="mx-auto flex min-h-dvh max-w-[620px] flex-col px-5 py-8">
      <div className="flex items-center justify-between"><Wordmark /><span className="num text-[13px] text-muted">{step} of 6</span></div>
      <div className="mt-6 flex gap-1.5">{STEPS.map((s, i) => <div key={s} className="h-1 flex-1 overflow-hidden rounded-full bg-line"><motion.div className="h-full bg-ink" initial={false} animate={{ width: i < step ? "100%" : "0%" }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} /></div>)}</div>
      <div className="relative mt-12 flex-1">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div key={step} custom={dir} initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -24 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
            {step === 1 && (
              <form onSubmit={(e) => { e.preventDefault(); next({ displayName, city, region, postalCode: zip }); }} className="space-y-5">
                <H title="Let's set up your agent" body="It buys, sells and trades for you. First, where are you? This is how it finds local deals. Your exact address stays private." />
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
              <form onSubmit={(e) => { e.preventDefault(); next({ categories: cats, brands: brands.split(",").map((b) => b.trim()).filter(Boolean), interests: interests || undefined }); }} className="space-y-5">
                <H title="What are you into?" body="Your agent watches these for deals and learns from everything you do. You can change it anytime." />
                <div className="flex flex-wrap gap-2">{categories.map((c) => { const on = cats.includes(c.slug); return (
                  <button type="button" key={c.slug} onClick={() => setCats((x) => on ? x.filter((y) => y !== c.slug) : [...x, c.slug])} className={cn("inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-[14px] font-medium transition-all", on ? "border-ink bg-ink text-white" : "border-line-2 hover:border-ink")}>
                    {on && <Check className="size-3.5" />}{c.name}</button>); })}</div>
                <Field label="Brands you like" hint="Separate with commas"><Input value={brands} onChange={(e) => setBrands(e.target.value)} placeholder="Apple, Herman Miller, Patagonia" /></Field>
                <Field label="Anything you're hunting for?" hint="Optional"><Input value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="Vintage film cameras, a standing desk" /></Field>
                <Nav busy={busy} back={back} />
              </form>
            )}
            {step === 3 && (
              <form onSubmit={(e) => { e.preventDefault(); next({ autonomy, maxPerTransactionCents: perTx ?? 0, monthlyLimitCents: monthly ?? 0, autoPurchase: autoBuy, autoSale: autoSell, negotiationStyle: style }); }} className="space-y-6">
                <H title="How much should it do on its own?" body="Start careful. You can raise this later, and every increase asks for your password." />
                <div className="grid gap-2" role="radiogroup">{([["scout", Eye, "Scout", "Finds deals and tells you. Never negotiates."], ["negotiate", Handshake, "Negotiate", "Bargains for you, asks before any deal. Recommended."], ["autonomous", Zap, "Autonomous", "Closes deals inside your limits without asking."]] as const).map(([v, Icon, t, b]) => (
                  <button type="button" role="radio" aria-checked={autonomy === v} key={v} onClick={() => setAutonomy(v)} className={cn("flex items-center gap-4 rounded-[14px] border px-4 py-3.5 text-left transition-colors", autonomy === v ? "border-ink ring-1 ring-ink" : "border-line hover:border-line-2")}>
                    <Icon className="size-5 shrink-0" /><span><span className="block text-[15px] font-semibold">{t}</span><span className="text-[13px] text-muted">{b}</span></span></button>))}</div>
                <div className="grid grid-cols-2 gap-3"><Field label="Most per purchase"><MoneyInput cents={perTx} onCents={setPerTx} /></Field><Field label="Most per month"><MoneyInput cents={monthly} onCents={setMonthly} /></Field></div>
                {autonomy === "autonomous" && <div className="divide-y divide-line border-y border-line"><Switch checked={autoBuy} onCheckedChange={setAutoBuy} label="Buy without asking" description={`Up to ${usd(perTx)} a purchase.`} /><Switch checked={autoSell} onCheckedChange={setAutoSell} label="Sell without asking" description="Never below the minimum you set per listing." /></div>}
                <Field label="Negotiating style"><Segmented value={style} onChange={setStyle} options={[{ value: "quick", label: "Close fast" }, { value: "balanced", label: "Balanced" }, { value: "patient", label: "Patient" }]} /></Field>
                <Nav busy={busy} back={back} />
              </form>
            )}
            {step === 4 && (
              <div className="space-y-5">
                <H title="Add a way to pay" body="This is a sandbox, so use a test card. Nothing is charged. Your agent can't spend until you add one." />
                {card ? <div className="flex items-center gap-3 rounded-[14px] bg-ink px-5 py-4 text-white"><CreditCard className="size-5" /><span className="num flex-1">Visa •••• 4242</span><Check className="size-5" /></div>
                  : <Button variant="secondary" size="lg" className="w-full" loading={busy} onClick={async () => { setBusy(true); try { const r = await api<{ paymentMethodId: string }>("/api/wallet/payment-methods", { body: { kind: "sandbox", behavior: "success", makeDefault: true } }); setCard(r.paymentMethodId); toast.success("Test card added"); } finally { setBusy(false); } }}><CreditCard className="size-4" />Add test card 4242</Button>}
                <Nav busy={busy} back={back} onNext={() => next({})} label={card ? "Continue" : "Skip for now"} />
              </div>
            )}
            {step === 5 && (
              <form onSubmit={(e) => { e.preventDefault(); next({ localPreference: local, pickupRadiusMiles: radius, carriers: [] }, line1 ? async () => { await api("/api/addresses", { body: { kind: "shipping", label: "Home", name: displayName || name, line1, city: city || "City", region, postalCode: zip || "94103", isDefault: true } }); } : undefined); }} className="space-y-5">
                <H title="How do you like to get things?" body="Pickup is faster and free. Shipping reaches more sellers. Your agent weighs both." />
                <Field label="Prefer"><Segmented value={local} onChange={setLocal} options={[{ value: "either", label: "Either" }, { value: "local", label: "Local pickup" }, { value: "shipped", label: "Shipping" }]} /></Field>
                <Field label={`Pickup within ${radius} miles`}><input type="range" min={1} max={100} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-ink" /></Field>
                <Field label="Delivery street address" hint={`Optional. ${city ? `${city}, ${region} ${zip}` : "City and ZIP from step one"}. Shared only after a deal is paid.`}><Input value={line1} onChange={(e) => setLine1(e.target.value)} autoComplete="address-line1" placeholder="123 Market St" /></Field>
                <Nav busy={busy} back={back} />
              </form>
            )}
            {step === 6 && (
              <div className="space-y-6">
                <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", bounce: 0.45, delay: 0.1 }} className="grid size-16 place-items-center rounded-[18px] bg-ink text-white"><Check className="size-7" /></motion.div>
                <H title="Your agent is ready" body="Tell it what you want in plain words. It searches, negotiates, and checks with you before anything you haven't allowed." />
                <ul className="space-y-2 text-[15px]">{["“Sell my MacBook Air. Don't go below $700.”", "“Find me a PS5 under $400 all-in.”", "“What is my stuff worth?”"].map((t) => <li key={t} className="rounded-[12px] bg-surface px-4 py-3 text-ink-2">{t}</li>)}</ul>
                <p className="text-[13px] text-muted">Want your own AI provider? Connect it later in Settings.</p>
                <Button size="lg" className="w-full" loading={busy} onClick={() => next({})}>Go to my agent</Button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
function H({ title, body }: { title: string; body: string }) { return <div className="mb-2"><h1 className="display text-[34px] sm:text-[42px]">{title}</h1><p className="mt-3 text-[15.5px] leading-relaxed text-ink-2">{body}</p></div>; }
function Nav({ busy, back, onNext, label = "Continue" }: { busy: boolean; back?: () => void; onNext?: () => void; label?: string }) {
  return <div className="flex items-center gap-2 pt-4">{back && <Button type="button" variant="ghost" onClick={back}>Back</Button>}<Button type={onNext ? "button" : "submit"} onClick={onNext} size="lg" className="ml-auto min-w-36" loading={busy}>{label}</Button></div>;
}
