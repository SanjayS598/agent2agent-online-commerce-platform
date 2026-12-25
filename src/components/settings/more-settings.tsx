"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { Check, Copy, KeyRound, MapPin, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, usd } from "@/lib/client/api";
import { Button, Chip, Dialog, Field, Input, MoneyInput, Segmented, Select, Switch } from "@/components/ui";
import { PushToggle } from "./push-toggle";
import { useStepUp } from "./step-up";
import { US_STATES } from "@/lib/geo";
import { cn } from "@/lib/cn";
import type { FeeRate } from "@/lib/domain/fees";
import { recommendedFor } from "@/lib/ai/auto";

/* ---------------- Notifications & delivery ---------------- */
type Notif = { email_digest: "off" | "daily" | "weekly"; push: boolean; quiet_hours: { enabled: boolean; start: string; end: string }; immediate: ("action" | "important" | "info")[]; timezone?: string };
type Fulfil = { preferred_carriers: string[]; delivery_speed: "economy" | "standard" | "express"; local_preference: "local" | "shipped" | "either"; pickup_radius_miles: number; max_shipping_cents: number };
export function NotificationSettings({ notif, fulfil, autoAdd, emailOn }: { notif: Notif; fulfil: Fulfil; autoAdd: boolean; emailOn: boolean }) {
  const router = useRouter();
  const [n, setN] = useState<Notif>({ ...notif, immediate: notif.immediate ?? ["action", "important"] });
  const [f, setF] = useState<Fulfil>(fulfil);
  const [add, setAdd] = useState(autoAdd);
  const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); try { await api("/api/profile", { method: "PATCH", body: { notifications: { ...n, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }, fulfillment: f, autoAddPurchases: add } }); toast.success("Preferences saved"); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(false); } }
  return (
    <div className="space-y-10">
      <div>
        <h3 className="wide mb-3 text-[22px] font-bold">Notifications</h3>
        <div className="divide-y divide-line border-y border-line">
          <Switch checked={n.push} onCheckedChange={(v) => setN({ ...n, push: v })} label="Push notifications" description="Send alerts to the devices you've turned on. Everything also appears under the bell." />
          <PushToggle onEnabled={() => setN((x) => ({ ...x, push: true }))} />
          <Switch checked={n.immediate.includes("important")} onCheckedChange={(v) => setN({ ...n, immediate: v ? [...new Set([...n.immediate, "important" as const])] : n.immediate.filter((x) => x !== "important") })} label="Tell me about progress right away" description="Deals agreed, shipments, payouts. Decisions that need you always notify." />
          <Switch checked={n.quiet_hours.enabled} onCheckedChange={(v) => setN({ ...n, quiet_hours: { ...n.quiet_hours, enabled: v } })} label="Quiet hours" description="Hold everything except urgent decisions overnight." />
        </div>
        {n.quiet_hours.enabled && (
          <div className="mt-4 flex gap-3">
            <Field label="From"><Input type="time" value={n.quiet_hours.start} onChange={(e) => setN({ ...n, quiet_hours: { ...n.quiet_hours, start: e.target.value } })} /></Field>
            <Field label="Until"><Input type="time" value={n.quiet_hours.end} onChange={(e) => setN({ ...n, quiet_hours: { ...n.quiet_hours, end: e.target.value } })} /></Field>
          </div>
        )}
        <Field label="Email summary" hint={emailOn ? "A digest of what your agent did" : "Email isn't set up on this server yet, so nothing is sent for now"} className="mt-5 max-w-sm"><Segmented value={n.email_digest} onChange={(v) => setN({ ...n, email_digest: v })} options={[{ value: "off", label: "Off" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }]} /></Field>
      </div>
      <div>
        <h3 className="wide mb-3 text-[22px] font-bold">Delivery preferences</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Prefer"><Segmented value={f.local_preference} onChange={(v) => setF({ ...f, local_preference: v })} options={[{ value: "either", label: "Either" }, { value: "local", label: "Local pickup" }, { value: "shipped", label: "Shipping" }]} /></Field>
          <Field label="Shipping speed"><Segmented value={f.delivery_speed} onChange={(v) => setF({ ...f, delivery_speed: v })} options={[{ value: "economy", label: "Economy" }, { value: "standard", label: "Standard" }, { value: "express", label: "Express" }]} /></Field>
          <Field label={`Pickup within ${f.pickup_radius_miles} miles`}><input type="range" min={1} max={100} value={f.pickup_radius_miles} onChange={(e) => setF({ ...f, pickup_radius_miles: Number(e.target.value) })} className="w-full accent-ink" /></Field>
          <Field label="Most you'd pay for shipping"><MoneyInput cents={f.max_shipping_cents} onCents={(c) => setF({ ...f, max_shipping_cents: c ?? 0 })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5">{["USPS", "UPS", "FedEx", "DHL"].map((c) => { const on = f.preferred_carriers.includes(c); return <button key={c} onClick={() => setF({ ...f, preferred_carriers: on ? f.preferred_carriers.filter((x) => x !== c) : [...f.preferred_carriers, c] })} className={`h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors ${on ? "bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line"}`}>{c}</button>; })}</div>
      </div>
      <Switch checked={add} onCheckedChange={setAdd} label="Add what I buy to my inventory" description="Keeps the value of what you own up to date, ready for upgrades later." />
      <Button onClick={save} loading={busy}>Save preferences</Button>
    </div>
  );
}

/* ---------------- Addresses ---------------- */
type Addr = { id: string; kind: string; label: string; name: string; line1: string; line2: string | null; city: string; region: string; postal_code: string; is_default: boolean };
export function AddressSettings({ addresses, defaultName }: { addresses: Addr[]; defaultName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ kind: "shipping", label: "", name: defaultName, line1: "", line2: "", city: "", region: "CA", postalCode: "" });
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) { e.preventDefault(); setBusy(true); try { await api("/api/addresses", { body: { ...a, line2: a.line2 || null, isDefault: true } }); toast.success("Address saved"); setOpen(false); router.refresh(); } finally { setBusy(false); } }
  async function remove(id: string) { await api(`/api/addresses/${id}`, { method: "DELETE" }); toast.success("Removed"); router.refresh(); }
  const KIND: Record<string, string> = { shipping: "Deliver to", return: "Ship from", pickup: "Meet at" };
  return (
    <div className="space-y-4">
      <p className="max-w-[62ch] text-[14px] text-muted">Your agent never shares these until a deal is paid. Pickup spots should be public places.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {addresses.map((x) => (
          <div key={x.id} className="flex gap-3 rounded-[20px] bg-surface p-5">
            <MapPin className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1 text-[14px]">
              <div className="mb-1 flex items-center gap-2"><span className="font-semibold">{KIND[x.kind]}</span>{x.is_default && <Chip className="h-5 text-[11px]">Default</Chip>}</div>
              <p className="text-ink-2">{x.label ? `${x.label}, ` : ""}{x.name}</p><p className="text-muted">{x.line1}{x.line2 ? `, ${x.line2}` : ""}, {x.city}, {x.region} {x.postal_code}</p>
            </div>
            <button onClick={() => remove(x.id)} className="self-start rounded-full p-1.5 text-muted hover:bg-surface hover:text-bad" aria-label="Remove address"><Trash2 className="size-4" /></button>
          </div>
        ))}
      </div>
      <Button variant="secondary" onClick={() => setOpen(true)}>Add an address</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Add an address">
        <form onSubmit={add} className="space-y-4">
          <Field label="Used for"><Segmented value={a.kind} onChange={(v) => setA({ ...a, kind: v })} options={[{ value: "shipping", label: "Deliveries" }, { value: "return", label: "Shipping out" }, { value: "pickup", label: "Pickups" }]} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Label"><Input value={a.label} onChange={(e) => setA({ ...a, label: e.target.value })} placeholder="Home" /></Field><Field label="Name"><Input value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} required /></Field></div>
          <Field label="Street"><Input value={a.line1} onChange={(e) => setA({ ...a, line1: e.target.value })} required minLength={3} autoComplete="address-line1" /></Field>
          <Field label="Apartment, suite"><Input value={a.line2} onChange={(e) => setA({ ...a, line2: e.target.value })} autoComplete="address-line2" /></Field>
          <div className="grid grid-cols-[1fr_90px_110px] gap-3">
            <Field label="City"><Input value={a.city} onChange={(e) => setA({ ...a, city: e.target.value })} required autoComplete="address-level2" /></Field>
            <Field label="State"><Select value={a.region} onChange={(e) => setA({ ...a, region: e.target.value })}>{US_STATES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            <Field label="ZIP"><Input value={a.postalCode} onChange={(e) => setA({ ...a, postalCode: e.target.value })} required pattern="\d{5}" inputMode="numeric" autoComplete="postal-code" className="num" /></Field>
          </div>
          <Button type="submit" className="w-full" loading={busy}>Save address</Button>
        </form>
      </Dialog>
    </div>
  );
}

/* ---------------- AI providers ---------------- */
type Conn = { id: string; provider: string; label: string; model: string | null; base_url?: string | null; credential_hint: string | null; status: string; is_default: boolean; fallback_authorized: boolean; last_error: string | null };
type Wire = "anthropic" | "openai" | "gemini" | "openai_compatible";
type Preset = { id: string; name: string; wire: Wire; base?: string; keyUrl?: string; model?: string; note: string; keyless?: boolean; customBase?: boolean; local?: boolean };
/** Any model behind one of four wire formats. Most hosts speak the OpenAI format. */
const PRESETS: Preset[] = [
  { id: "anthropic", name: "Anthropic", wire: "anthropic", keyUrl: "https://platform.claude.com/settings/keys", note: "Claude models" },
  { id: "openai", name: "OpenAI", wire: "openai", keyUrl: "https://platform.openai.com/api-keys", note: "GPT models" },
  { id: "gemini", name: "Google Gemini", wire: "gemini", keyUrl: "https://aistudio.google.com/apikey", note: "Gemini models" },
  { id: "openrouter", name: "OpenRouter", wire: "openai_compatible", base: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", note: "Many models, one key" },
  { id: "groq", name: "Groq", wire: "openai_compatible", base: "https://api.groq.com/openai/v1", keyUrl: "https://console.groq.com/keys", note: "Fast open models" },
  { id: "mistral", name: "Mistral", wire: "openai_compatible", base: "https://api.mistral.ai/v1", keyUrl: "https://console.mistral.ai/api-keys", note: "Mistral models" },
  { id: "deepseek", name: "DeepSeek", wire: "openai_compatible", base: "https://api.deepseek.com/v1", keyUrl: "https://platform.deepseek.com/api_keys", note: "DeepSeek models" },
  { id: "xai", name: "xAI", wire: "openai_compatible", base: "https://api.x.ai/v1", keyUrl: "https://console.x.ai", note: "Grok models" },
  { id: "together", name: "Together AI", wire: "openai_compatible", base: "https://api.together.xyz/v1", keyUrl: "https://api.together.ai/settings/api-keys", note: "Open models" },
  { id: "local", name: "On this computer", wire: "openai_compatible", base: "http://host.docker.internal:11434/v1", model: "granite4.2:8b", keyless: true, customBase: true, local: true, note: "Ollama or LM Studio" },
  { id: "custom", name: "Other", wire: "openai_compatible", customBase: true, note: "Any OpenAI-compatible API" },
];
const WIRE_NAME: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Google Gemini", openai_compatible: "OpenAI-compatible" };
const host = (u?: string | null) => { try { return u ? new URL(u).host : ""; } catch { return ""; } };

const CONNECT_RESULT: Record<string, { good?: boolean; text: string }> = {
  connected: { good: true, text: "OpenRouter is connected and your agent is using it." },
  declined: { text: "You didn't approve the connection, so nothing changed." },
  credit: { text: "Your OpenRouter account has no credit yet. Add some there, then sign in again." },
  failed: { text: "OpenRouter couldn't be connected. Try again, or paste a key instead." },
};
const spent = (micros: number) => micros <= 0 ? "" : micros < 10_000 ? ", under 1¢" : `, about $${(micros / 1e6).toFixed(2)}`;
export interface AiFees { plan: FeeRate; own: FeeRate; using: boolean }

export function AiSettings({ conns, usage, platformAi, localAllowed, fees, connect }: { conns: Conn[]; usage: Record<string, { tokens: number; micros: number }>; platformAi: boolean; localAllowed: boolean; fees: AiFees; connect?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const presets = PRESETS.filter((p) => !p.local || localAllowed);
  const [preset, setPreset] = useState<Preset>(PRESETS[0]);
  const [apiKey, setApiKey] = useState(""); const [baseUrl, setBaseUrl] = useState(""); const [model, setModel] = useState("");
  const [models, setModels] = useState<string[] | null>(null); const [loadingModels, setLoadingModels] = useState(false);
  const [busy, setBusy] = useState(false);
  const pick = (p: Preset) => { setPreset(p); setBaseUrl(p.base ?? ""); setModel(p.model ?? ""); setModels(null); };
  const payload = () => ({ provider: preset.wire, apiKey, baseUrl: preset.wire === "openai_compatible" ? baseUrl || preset.base || null : null });
  async function loadModels() {
    setLoadingModels(true);
    try { const r = await api<{ models: string[] }>("/api/ai/models", { body: payload() }); setModels(r.models); if (!r.models.length) toast("No models listed. Type the model ID instead."); else if (auto ? model && !r.models.includes(model) : !model || !r.models.includes(model)) setModel(preset.model && r.models.includes(preset.model) ? preset.model : ""); }
    finally { setLoadingModels(false); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api<{ model: string }>("/api/ai/connections", { body: { ...payload(), label: preset.name, model: model.trim() || null, makeDefault: true } });
      toast.success(`Connected. Your agent now uses ${r.model}.`); setOpen(false); setApiKey(""); router.refresh();
    } catch { /* the error toast is already shown */ } finally { setBusy(false); }
  }
  async function patch(id: string, body: Record<string, unknown>) { await api(`/api/ai/connections/${id}`, { method: "PATCH", body }); router.refresh(); }
  async function remove(id: string) { await api(`/api/ai/connections/${id}`, { method: "DELETE" }); toast.success("Disconnected. The key still exists at your provider until you delete it there."); router.refresh(); }
  async function retest(id: string) { setTesting(id); try { await api(`/api/ai/connections/${id}`, { method: "PATCH", body: { retest: true } }); toast.success("Working again"); router.refresh(); } catch { /* the toast says why */ } finally { setTesting(null); } }
  const [testing, setTesting] = useState<string | null>(null);
  const needsKey = !preset.keyless;
  const rec = recommendedFor(preset.wire, preset.customBase ? baseUrl : preset.base), auto = !!rec;
  const result = connect ? CONNECT_RESULT[connect] : undefined;
  const cheaper = fees.own.bps < fees.plan.bps;
  return (
    <div className="space-y-5">
      {result && <p role="status" className={cn("rounded-[14px] px-5 py-4 text-[15px] font-semibold", result.good ? "bg-bid-soft" : "bg-surface")}>{result.text}</p>}
      <section className="rounded-[20px] bg-ink p-6 text-white sm:p-8">
        <h3 className="wide text-[22px] font-bold leading-tight">{!cheaper ? "Bring your own AI" : fees.using ? "Your own AI is saving you money" : "Bring your own AI, pay a lower fee"}</h3>
        {cheaper && (
          <p className="num mt-5 flex items-center gap-4" aria-label={fees.using ? `Your seller fee is ${fees.own.bps / 100}% instead of ${fees.plan.bps / 100}%` : `Your seller fee would drop from ${fees.plan.bps / 100}% to ${fees.own.bps / 100}%`}>
            <span aria-hidden className="relative text-[30px] font-bold text-white/60 sm:text-[38px]">{fees.plan.bps / 100}%<motion.span className="absolute left-0 top-1/2 h-[4px] w-full origin-left rounded-full bg-ask" initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.25, duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }} /></span>
            <motion.span aria-hidden className="display text-[60px] sm:text-[76px]" initial={reduce ? false : { x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.45, type: "spring", stiffness: 170, damping: 19 }}>{fees.own.bps / 100}%</motion.span>
            <span aria-hidden className="text-[15px] font-semibold leading-snug text-white/85">on the first {usd(fees.own.tierCents)}<br />of every sale</span>
          </p>
        )}
        <p className="mt-4 max-w-[58ch] text-[15px] leading-relaxed text-white/85">You pay your provider for what your agent uses, and Pro is half price too. We pick a low-cost model that suits this work, or you choose your own.</p>
        {!fees.using && <>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <a href="/auth/openrouter" className="meet inline-flex h-11 items-center rounded-[12px] bg-white px-5 text-[15px] font-bold text-ink hover:text-white">Sign in with OpenRouter</a>
            <button type="button" onClick={() => { pick(PRESETS[0]); setOpen(true); }} className="inline-flex h-11 items-center rounded-[12px] border border-white/40 px-5 text-[15px] font-bold transition-colors hover:border-white">Use an API key</button>
          </div>
          <p className="mt-4 max-w-[58ch] text-[13.5px] leading-relaxed text-white/75">One OpenRouter account runs GPT, Claude and Gemini models, with no key to copy. We suggest a $10 spending cap, which you can change before you approve.</p>
        </>}
      </section>
      <p className="max-w-[64ch] text-[14px] text-muted">Your agent thinks with the option marked In use. Keys are encrypted and never shown again.</p>
      {conns.map((x) => x.provider === "platform" ? (
        <div key={x.id} className="flex flex-wrap items-center gap-4 rounded-[20px] bg-surface p-5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2"><p className="text-[15px] font-semibold">Amidly built-in</p>{(x.is_default || !conns.some((c) => c.is_default)) && <Chip tone="ink" className="h-5 text-[11px]">In use</Chip>}</div>
            <p className="text-[13px] text-muted">{platformAi ? "Included. No key needed." : "AI is off on this server, so your agent follows built-in rules."}</p>
          </div>
          {!x.is_default && conns.some((c) => c.is_default) && <Button size="sm" variant="secondary" onClick={() => patch(x.id, { makeDefault: true })}>Use this</Button>}
        </div>
      ) : (
        <div key={x.id} className="flex flex-wrap items-center gap-4 rounded-[20px] bg-surface p-5">
          <div className="min-w-0 flex-1 basis-[240px]">
            <div className="flex items-center gap-2"><p className="text-[15px] font-semibold">{x.label}</p>{x.is_default && <Chip tone="ink" className="h-5 text-[11px]">In use</Chip>}{x.status !== "active" && <Chip tone="warn" className="h-5 text-[11px]">{x.status === "error" ? "Needs attention" : x.status}</Chip>}</div>
            <p className="num text-[13px] text-muted [overflow-wrap:anywhere]">{x.model ?? `Recommended model${recommendedFor(x.provider, x.base_url) ? `, ${recommendedFor(x.provider, x.base_url)!.models[0]}` : ""}`}{x.provider === "openai_compatible" && x.base_url ? `, ${host(x.base_url)}` : `, ${WIRE_NAME[x.provider] ?? x.provider}`}{x.credential_hint && x.credential_hint !== "none" ? `, key ${x.credential_hint}` : ""}{usage[x.id]?.tokens ? `, ${usage[x.id].tokens.toLocaleString()} tokens this month${spent(usage[x.id].micros)}` : ""}</p>
            {x.last_error && <p className="mt-1 text-[12.5px] text-bad">{x.last_error}</p>}
          </div>
          {(x.status === "error" || x.last_error) && <Button size="sm" variant="secondary" loading={testing === x.id} onClick={() => retest(x.id)}>Check again</Button>}
          {x.is_default ? <Button size="sm" variant="ghost" onClick={() => patch(x.id, { makeDefault: false })}>Stop using</Button> : <Button size="sm" variant="secondary" onClick={() => patch(x.id, { makeDefault: true })}>Use this</Button>}
          <Button size="sm" variant="ghost" onClick={() => remove(x.id)}>Disconnect</Button>
        </div>
      ))}
      {fees.using && <Button variant="secondary" onClick={() => { pick(PRESETS[0]); setOpen(true); }}>Connect another provider</Button>}
      <Dialog open={open} onOpenChange={setOpen} title="Connect an AI provider" description="Pick where your model runs. We check it with a tiny test request before saving.">
        <form onSubmit={add} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }} className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label="Provider">
            {presets.map((p) => (
              <button type="button" role="radio" aria-checked={preset.id === p.id} key={p.id} onClick={() => pick(p)}
                className={cn("rounded-[12px] border px-3 py-2.5 text-left transition-colors", preset.id === p.id ? "border-ink ring-1 ring-ink" : "border-line hover:border-line-2")}>
                <span className="block text-[13.5px] font-semibold">{p.name}</span><span className="block truncate text-[12px] text-muted">{p.note}</span>
              </button>
            ))}
          </div>
          {preset.customBase && <Field label="Base URL" hint={preset.local ? "Ollama's default. LM Studio uses port 1234." : "The address that ends in /v1"}><Input type="url" value={baseUrl} onChange={(e) => { setBaseUrl(e.target.value); setModels(null); }} placeholder="https://api.example.com/v1" required className="num" /></Field>}
          {needsKey && <Field label="API key" hint={preset.keyUrl ? undefined : "If the endpoint needs one"}>
            <Input type="password" value={apiKey} onChange={(e) => { setApiKey(e.target.value); setModels(null); }} required={preset.wire !== "openai_compatible" || !preset.customBase} autoComplete="off" className="num" />
            {preset.keyUrl && <a href={preset.keyUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-[12.5px] text-bid hover:underline">Get your {preset.name} key</a>}
          </Field>}
          {(rec || preset.local) && (
            <div className="rounded-[14px] bg-bid-soft px-4 py-3.5">
              <p className="text-[13px] font-semibold text-ink-2">Recommended for Amidly</p>
              <p className="num mt-0.5 text-[15.5px] font-bold [overflow-wrap:anywhere]">{rec?.models[0] ?? preset.model}</p>
              <p className="mt-1 text-[13px] leading-snug text-ink-2">{rec ? `${rec.why} Leave the model empty to use it. If it's ever unavailable, your agent switches to ${rec.models[1]}.` : `Runs on most laptops. Download it first with: ollama pull ${preset.model}`}</p>
            </div>
          )}
          <Field label="Model">
            <div className="flex gap-2">
              <Input value={model} onChange={(e) => setModel(e.target.value)} list="ai-models" placeholder={auto ? "Use the recommended model" : "Load the list or type a model ID"} className="num flex-1" required={!auto} />
              <Button type="button" variant="secondary" loading={loadingModels} disabled={needsKey && apiKey.length < 8 && !preset.customBase} onClick={loadModels}>{models ? "Reload" : "Load models"}</Button>
            </div>
            <datalist id="ai-models">{(models ?? []).map((m) => <option key={m} value={m} />)}</datalist>
            {models && models.length > 0 && <p className="mt-1.5 text-[12.5px] text-muted">{models.length} models available. Start typing to filter.</p>}
          </Field>
          <Button type="submit" className="w-full" loading={busy}>Test and connect</Button>
        </form>
      </Dialog>
    </div>
  );
}

/* ---------------- Developer keys ---------------- */
type Key = { id: string; name: string; key_prefix: string; scopes: string[]; last_used_at: string | null; expires_at: string | null; revoked_at: string | null; created_at: string };
const SCOPES = [{ v: "read", label: "Read", body: "See listings, missions, negotiations and transactions." }, { v: "listings:write", label: "Add items", body: "Add items to your inventory. You publish them yourself." }, { v: "missions:write", label: "Start missions", body: "Create buying missions in Scout mode." }, { v: "negotiate", label: "Negotiate", body: "Send your agent after listings, steer negotiations." }, { v: "transact", label: "Transact", body: "Confirm handovers and manage returns. Never approves spending." }] as const;
export function DeveloperSettings({ keys }: { keys: Key[] }) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [scopes, setScopes] = useState<string[]>(["read"]); const [days, setDays] = useState("90");
  const [secret, setSecret] = useState<string | null>(null); const [copied, setCopied] = useState(false); const [busy, setBusy] = useState(false);
  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { const r = await stepUp((password) => api<{ secret: string }>("/api/developer/keys", { body: { name, scopes, expiresInDays: days === "0" ? null : Number(days), password }, quiet: true }), "This key can act for your agent."); setSecret(r.secret); setOpen(false); setName(""); router.refresh(); }
    catch (x) { if (x instanceof ApiError && x.code !== "canceled") toast.error(x.message); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) { if (!confirm("Revoke this key? Anything using it stops working immediately.")) return; await api(`/api/developer/keys/${id}`, { method: "DELETE" }); toast.success("Key revoked"); router.refresh(); }
  const live = keys.filter((k) => !k.revoked_at);
  return (
    <div className="space-y-5">
      <p className="max-w-[64ch] text-[14px] text-muted">Let an agent you run elsewhere use Amidly through the REST API or MCP. Keys can never raise spending limits, approve purchases or change your settings. <a href="/developers" className="font-medium text-ink underline">Read the docs</a></p>
      {secret && (
        <div className="rounded-[16px] bg-ink p-5 text-white">
          <p className="text-[14px] font-semibold text-white/85">Copy your key now. You won&apos;t see it again.</p>
          <div className="mt-2 flex items-center gap-2"><code className="num min-w-0 flex-1 truncate rounded-[10px] bg-white/10 px-3 py-2 text-[13px]">{secret}</code>
            <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(secret); setCopied(true); }}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? "Copied" : "Copy"}</Button></div>
          <button onClick={() => { setSecret(null); setCopied(false); }} className="mt-3 text-[14px] font-semibold text-white">I&apos;ve saved it</button>
        </div>
      )}
      {live.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {live.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-4 py-3.5">
              <KeyRound className="size-4 text-muted" />
              <div className="min-w-0 flex-1"><p className="text-[14.5px] font-semibold">{k.name}</p><p className="num text-[12.5px] text-muted">{k.key_prefix}…, {k.scopes.join(", ")}, {k.last_used_at ? `last used ${new Date(k.last_used_at).toLocaleDateString()}` : "never used"}{k.expires_at ? `, expires ${new Date(k.expires_at).toLocaleDateString()}` : ""}</p></div>
              <Button size="sm" variant="ghost" className="text-bad" onClick={() => revoke(k.id)}>Revoke</Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={live.length >= 10}>Create a key</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Create an API key">
        <form onSubmit={create} className="space-y-4">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="My home server agent" required /></Field>
          <Field label="What this key can do">
            <div className="space-y-1.5">{SCOPES.map((s) => (
              <label key={s.v} className="flex cursor-pointer gap-3 rounded-[10px] border border-line px-3.5 py-2.5 has-[:checked]:border-ink">
                <input type="checkbox" className="mt-1 size-4 accent-ink" checked={scopes.includes(s.v)} onChange={(e) => setScopes((x) => e.target.checked ? [...x, s.v] : x.filter((y) => y !== s.v))} />
                <span><span className="block text-[14px] font-medium">{s.label}</span><span className="text-[12.5px] text-muted">{s.body}</span></span>
              </label>))}</div>
          </Field>
          <Field label="Expires"><Select value={days} onChange={(e) => setDays(e.target.value)}><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In a year</option><option value="0">Never</option></Select></Field>
          <Button type="submit" className="w-full" loading={busy} disabled={!scopes.length || !name}>Create key</Button>
        </form>
      </Dialog>
    </div>
  );
}

/* ---------------- Data & account ---------------- */
export function DataSettings({ agentStopped }: { agentStopped: boolean }) {
  const [open, setOpen] = useState(false); const [pw, setPw] = useState(""); const [confirmText, setConfirmText] = useState(""); const [busy, setBusy] = useState(false);
  async function del(e: React.FormEvent) { e.preventDefault(); setBusy(true); try { await api("/api/account", { method: "DELETE", body: { password: pw, confirm: confirmText } }); window.location.href = "/"; } finally { setBusy(false); } }
  return (
    <div className="space-y-8">
      <div><h3 className="wide text-[22px] font-bold">Download your data</h3><p className="mt-1 max-w-[62ch] text-[14px] text-muted">Everything you and your agent created: listings, missions, negotiation transcripts, transactions and memory. Secrets aren&apos;t included.</p>
        <a href="/api/account/export" download className="mt-3 inline-flex h-10 items-center rounded-[10px] border border-line-2 px-4 text-[14px] font-medium hover:border-ink">Download JSON</a></div>
      <div><h3 className="wide text-[22px] font-bold">Emergency stop</h3><p className="mt-1 max-w-[62ch] text-[14px] text-muted">{agentStopped ? "Your agent is stopped. Resume your agent from the top bar." : "Stops your agent, pauses every mission and negotiation, and cancels pending purchases. Paid deliveries keep moving."}</p></div>
      <div className="rounded-[16px] border border-bad/30 p-5"><h3 className="wide text-[22px] font-bold text-bad">Delete account</h3><p className="mt-1 max-w-[62ch] text-[14px] text-muted">Removes your profile, agent, listings and memory. Records of completed transactions are kept, anonymized, as the law requires. You can&apos;t delete while a transaction is in progress.</p>
        <Button variant="danger" className="mt-3" onClick={() => setOpen(true)}>Delete my account</Button></div>
      <Dialog open={open} onOpenChange={setOpen} title="Delete your account?" description="This can't be undone.">
        <form onSubmit={del} className="space-y-4">
          <Field label="Password"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required /></Field>
          <Field label="Type DELETE to confirm"><Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
          <Button type="submit" variant="danger" className="w-full" loading={busy} disabled={confirmText !== "DELETE" || !pw}>Delete forever</Button>
        </form>
      </Dialog>
    </div>
  );
}
