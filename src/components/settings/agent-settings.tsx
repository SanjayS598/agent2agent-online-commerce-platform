"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { Eye, Handshake, Zap, X } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { AgentMark, Button, Field, Input, MoneyInput, Segmented, Switch, Chip } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { useStepUp } from "./step-up";

const MODES = [
  { v: "scout", icon: Eye, title: "Scout", body: "Finds deals and reports back. Never negotiates or commits." },
  { v: "negotiate", icon: Handshake, title: "Negotiate", body: "Bargains for you, then asks before any deal." },
  { v: "autonomous", icon: Zap, title: "Autonomous", body: "Closes deals without asking, inside your spending limits." },
] as const;

export function AgentSettings({ agent }: { agent: { name: string; handle: string; autonomy_mode: string; status: string; reputation_score: number; completed_transactions: number } }) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [name, setName] = useState(agent.name);
  const [mode, setMode] = useState(agent.autonomy_mode);
  const [busy, setBusy] = useState(false);
  async function saveMode(v: string) {
    const prev = mode; setMode(v);
    try { await stepUp((password) => api("/api/agent", { method: "PATCH", body: { autonomy: v, password }, quiet: true }), v === "autonomous" ? "Autonomous mode lets your agent spend without asking, up to your limits." : "This gives your agent more independence."); toast.success(`${MODES.find((m) => m.v === v)!.title} mode on`); router.refresh(); }
    catch (e) { setMode(prev); if ((e as { code?: string }).code !== "canceled") toast.error((e as Error).message); }
  }
  return (
    <div className="space-y-10">
      <div className="flex items-center gap-4">
        <AgentMark handle={agent.handle} size={56} />
        <form className="flex flex-1 items-end gap-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api("/api/agent", { method: "PATCH", body: { name } }); toast.success("Renamed"); router.refresh(); } finally { setBusy(false); } }}>
          <Field label="Agent name" className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={60} /></Field>
          {name !== agent.name && <Button type="submit" loading={busy}>Save</Button>}
        </form>
      </div>
      <p className="num -mt-6 text-[13px] text-muted">@{agent.handle}, rated {Number(agent.reputation_score).toFixed(1)} across {agent.completed_transactions} deals</p>
      <div>
        <h3 className="wide mb-1 text-[20px] font-bold">How much your agent does without asking</h3>
        <p className="mb-4 text-[13.5px] text-muted">You can change this per mission too. Spending limits always apply.</p>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
          {MODES.map((m) => (
            <button key={m.v} role="radio" aria-checked={mode === m.v} onClick={() => mode !== m.v && saveMode(m.v)} className={cn("group relative overflow-hidden rounded-[22px] p-5 text-left transition-colors", mode === m.v ? "text-white" : "bg-surface hover:bg-line")}>
              {mode === m.v && <motion.span layoutId="mode-ring" className="absolute inset-0 rounded-[22px] bg-ink" transition={{ type: "spring", bounce: 0.25, duration: 0.55 }} />}
              <m.icon className="relative mb-5 size-8 transition-transform duration-500 ease-[var(--ease-snap)] group-hover:-rotate-12 group-hover:scale-110" strokeWidth={2.5} />
              <p className="wide relative text-[20px] font-bold">{m.title}</p>
              <p className={cn("relative mt-1 text-[14px] leading-snug", mode === m.v ? "text-white/85" : "text-ink-2")}>{m.body}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

type Perms = { version: number; max_per_transaction_cents: number; daily_limit_cents: number; weekly_limit_cents: number; monthly_limit_cents: number; max_shipping_cents: number; approval_threshold_cents: number; max_outstanding_cents: number; min_seller_reputation: number; auto_purchase_categories: string[]; restricted_categories: string[]; auto_purchase_enabled: boolean; auto_sale_enabled: boolean };
const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
export type Change = { id: string; at: string; what: string };
export function PermissionSettings({ perms, categories, changes }: { perms: Perms; categories: { slug: string; name: string }[]; changes: Change[] }) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [p, setP] = useState(perms);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Perms>(k: K, v: Perms[K]) => setP((s) => ({ ...s, [k]: v }));
  const dirty = (Object.keys(perms) as (keyof Perms)[]).some((k) => changed(perms[k], p[k]));
  const err = p.max_per_transaction_cents > p.daily_limit_cents ? "Per-purchase can't exceed the daily limit." : p.daily_limit_cents > p.weekly_limit_cents ? "Daily can't exceed weekly." : p.weekly_limit_cents > p.monthly_limit_cents ? "Weekly can't exceed monthly." : null;
  // An empty list means every category, so it's expanded for display and stored explicitly once edited.
  const autos = (s: Perms) => (s.auto_purchase_categories.length ? s.auto_purchase_categories : categories.map((c) => c.slug));
  function pickCategory(s: Perms, slug: string, to: string): Perms {
    const restricted_categories = to === "never" ? [...s.restricted_categories, slug] : s.restricted_categories.filter((x) => x !== slug);
    if (!s.auto_purchase_enabled) return { ...s, restricted_categories };
    const list = to === "auto" ? [...new Set([...autos(s), slug])] : autos(s).filter((x) => x !== slug);
    // Nothing left to buy alone: turn it off, rather than store an empty list that would mean everything.
    return list.length ? { ...s, restricted_categories, auto_purchase_categories: list.length === categories.length ? [] : list } : { ...s, restricted_categories, auto_purchase_categories: [], auto_purchase_enabled: false };
  }
  async function save() {
    setBusy(true);
    const patch = Object.fromEntries((Object.keys(perms) as (keyof Perms)[]).filter((k) => k !== "version" && changed(perms[k], p[k])).map((k) => [k, p[k]]));
    try { await stepUp((password) => api("/api/permissions", { method: "PUT", body: { version: perms.version, patch, password }, quiet: true }), "You're raising what your agent can spend or do without asking."); toast.success("Limits saved"); router.refresh(); }
    catch (e) { if ((e as { code?: string }).code !== "canceled") toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  const limits: [keyof Perms, string, string?][] = [["max_per_transaction_cents", "Per purchase"], ["daily_limit_cents", "Per day"], ["weekly_limit_cents", "Per week"], ["monthly_limit_cents", "Per month"], ["max_shipping_cents", "Shipping, at most"], ["max_outstanding_cents", "Promised at once", "Across every deal in progress"], ["approval_threshold_cents", "Ask me above", "0 means no extra check"]];
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {limits.map(([k, label, hint]) => <Field key={k} label={label} hint={hint}><MoneyInput cents={p[k] as number} onCents={(c) => set(k, (c ?? 0) as never)} /></Field>)}
      </div>
      <div className="divide-y divide-line border-y border-line">
        <Switch checked={p.auto_purchase_enabled} onCheckedChange={(v) => set("auto_purchase_enabled", v)} label="Let my agent buy without asking" description={`Only in Autonomous mode, only under ${usd(p.approval_threshold_cents || p.max_per_transaction_cents)}, and only inside the limits above.`} />
        <Switch checked={p.auto_sale_enabled} onCheckedChange={(v) => set("auto_sale_enabled", v)} label="Let my agent sell without asking" description="Only for listings where you turned on auto-sell, and never below your minimum." />
      </div>
      <Field label="Seller rating, at least" hint="Your agent skips sellers rated below this. New sellers start at 5.0."><Segmented value={String(p.min_seller_reputation)} onChange={(v) => set("min_seller_reputation", Number(v))} options={[{ value: "0", label: "Anyone" }, { value: "3", label: "3.0" }, { value: "4", label: "4.0" }, { value: "4.5", label: "4.5" }]} /></Field>
      <div>
        <h3 className="wide text-[22px] font-bold">What your agent may buy</h3>
        <p className="mb-4 mt-1 max-w-[62ch] text-[14.5px] text-ink-2">{p.auto_purchase_enabled ? "Choose where your agent can buy without asking, where you're asked first, and what your agent never buys." : "Your agent asks before every purchase. Pick anything your agent should never buy."}</p>
        <ul className="space-y-1.5">{categories.map((c) => { const never = p.restricted_categories.includes(c.slug), v = never ? "never" : p.auto_purchase_enabled && autos(p).includes(c.slug) ? "auto" : "ask"; return (
          <li key={c.slug} className="flex flex-wrap items-center justify-between gap-3"><span className="text-[15px] font-semibold">{c.name}</span>
            <Segmented value={v} onChange={(n) => setP((s) => pickCategory(s, c.slug, n))} options={[{ value: "never", label: "Never" }, { value: "ask", label: "Ask me" }, ...(p.auto_purchase_enabled ? [{ value: "auto", label: "Don't ask" }] : [])]} /></li>); })}</ul>
      </div>
      {err && <p className="text-[13.5px] text-bad">{err}</p>}
      <div className="flex items-center gap-3">
        <Button onClick={save} loading={busy} disabled={!dirty || !!err}>Save limits</Button>
        {dirty && <Button variant="ghost" onClick={() => setP(perms)}>Discard</Button>}
        <span className="text-[12.5px] text-muted">Raising a limit asks for your password. Every change is logged.</span>
      </div>
      {changes.length > 0 && <div><h3 className="wide mb-3 text-[22px] font-bold">Permission history</h3><ul className="snap space-y-3">{changes.map((c) => <li key={c.id} className="grid gap-x-5 text-[14.5px] sm:grid-cols-[150px_1fr]"><span className="num text-ink-2"><LocalTime at={c.at} /></span><span className="font-semibold">{c.what}</span></li>)}</ul></div>}
    </div>
  );
}

type Pref = { id: string; kind: string; value: string; source: string };
export function MemorySettings({ prefs }: { prefs: Pref[] }) {
  const router = useRouter();
  const [value, setValue] = useState(""); const [kind, setKind] = useState("interest");
  async function add(e: React.FormEvent) { e.preventDefault(); await api("/api/agent/memory", { body: { kind, value } }); setValue(""); router.refresh(); }
  async function del(body: Record<string, unknown>, msg: string) { await api("/api/agent/memory", { method: "DELETE", body }); toast.success(msg); router.refresh(); }
  const groups = prefs.reduce<Record<string, Pref[]>>((g, p) => ((g[p.kind] ??= []).push(p), g), {});
  return (
    <div className="space-y-6">
      <p className="max-w-[62ch] text-[14px] text-muted">What your agent remembers about your taste. Your agent learns from what you buy, sell and reject. Remove anything you don&apos;t want used.</p>
      {Object.keys(groups).length === 0 && <p className="text-[14px] text-muted">Nothing yet.</p>}
      {Object.entries(groups).map(([k, list]) => (
        <div key={k}><p className="mb-2 text-[13px] font-medium capitalize text-muted">{k.replace("_", " ")}</p>
          <div className="flex flex-wrap gap-1.5">{list.map((p) => (
            <span key={p.id} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface pl-3 pr-1.5 text-[13px]">{p.value}{p.source === "learned" && <Chip className="h-5 bg-paper text-[10.5px]">learned</Chip>}
              <button onClick={() => del({ id: p.id }, "Forgotten")} className="grid size-5 place-items-center rounded-full hover:bg-line" aria-label={`Forget ${p.value}`}><X className="size-3" /></button></span>
          ))}</div></div>
      ))}
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 rounded-[10px] border border-line-2 bg-paper px-3 text-[14px]" aria-label="Kind">{["interest", "brand", "category", "condition", "requirement", "negotiation", "delivery"].map((k) => <option key={k} value={k}>{k}</option>)}</select>
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Something your agent should know" className="min-w-[220px] flex-1" maxLength={200} />
        <Button type="submit" variant="secondary" disabled={!value.trim()}>Add</Button>
      </form>
      {prefs.length > 0 && <Button variant="ghost" className="text-bad" onClick={() => { if (confirm("Forget everything your agent has learned about you?")) del({ all: true }, "Memory cleared"); }}>Clear all memory</Button>}
    </div>
  );
}
