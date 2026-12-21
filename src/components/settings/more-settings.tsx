"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, MapPin, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, usd } from "@/lib/client/api";
import { Button, Chip, Dialog, Field, Input, MoneyInput, Segmented, Select, Switch } from "@/components/ui";
import { useStepUp } from "./step-up";
import { US_STATES } from "@/lib/geo";

/* ---------------- Notifications & delivery ---------------- */
type Notif = { email_digest: "off" | "daily" | "weekly"; push: boolean; quiet_hours: { enabled: boolean; start: string; end: string }; immediate: ("action" | "important" | "info")[] };
type Fulfil = { preferred_carriers: string[]; delivery_speed: "economy" | "standard" | "express"; local_preference: "local" | "shipped" | "either"; pickup_radius_miles: number; max_shipping_cents: number };
export function NotificationSettings({ notif, fulfil }: { notif: Notif; fulfil: Fulfil }) {
  const router = useRouter();
  const [n, setN] = useState<Notif>({ ...notif, immediate: notif.immediate ?? ["action", "important"] });
  const [f, setF] = useState<Fulfil>(fulfil);
  const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); try { await api("/api/profile", { method: "PATCH", body: { notifications: n, fulfillment: f } }); toast.success("Saved"); router.refresh(); } finally { setBusy(false); } }
  return (
    <div className="space-y-10">
      <div>
        <h3 className="mb-3 text-[15px] font-semibold">Notifications</h3>
        <div className="divide-y divide-line border-y border-line">
          <Switch checked={n.push} onCheckedChange={(v) => setN({ ...n, push: v })} label="In-app alerts" description="Pop up when something needs you." />
          <Switch checked={n.immediate.includes("important")} onCheckedChange={(v) => setN({ ...n, immediate: v ? [...new Set([...n.immediate, "important" as const])] : n.immediate.filter((x) => x !== "important") })} label="Tell me about progress right away" description="Deals agreed, shipments, payouts. Decisions that need you always notify." />
          <Switch checked={n.quiet_hours.enabled} onCheckedChange={(v) => setN({ ...n, quiet_hours: { ...n.quiet_hours, enabled: v } })} label="Quiet hours" description="Hold everything except urgent decisions overnight." />
        </div>
        {n.quiet_hours.enabled && (
          <div className="mt-4 flex gap-3">
            <Field label="From"><Input type="time" value={n.quiet_hours.start} onChange={(e) => setN({ ...n, quiet_hours: { ...n.quiet_hours, start: e.target.value } })} /></Field>
            <Field label="Until"><Input type="time" value={n.quiet_hours.end} onChange={(e) => setN({ ...n, quiet_hours: { ...n.quiet_hours, end: e.target.value } })} /></Field>
          </div>
        )}
        <Field label="Email summary" className="mt-4 max-w-xs"><Segmented value={n.email_digest} onChange={(v) => setN({ ...n, email_digest: v })} options={[{ value: "off", label: "Off" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }]} /></Field>
      </div>
      <div>
        <h3 className="mb-3 text-[15px] font-semibold">Delivery preferences</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Prefer"><Segmented value={f.local_preference} onChange={(v) => setF({ ...f, local_preference: v })} options={[{ value: "either", label: "Either" }, { value: "local", label: "Local pickup" }, { value: "shipped", label: "Shipping" }]} /></Field>
          <Field label="Shipping speed"><Segmented value={f.delivery_speed} onChange={(v) => setF({ ...f, delivery_speed: v })} options={[{ value: "economy", label: "Economy" }, { value: "standard", label: "Standard" }, { value: "express", label: "Express" }]} /></Field>
          <Field label={`Pickup within ${f.pickup_radius_miles} miles`}><input type="range" min={1} max={100} value={f.pickup_radius_miles} onChange={(e) => setF({ ...f, pickup_radius_miles: Number(e.target.value) })} className="w-full accent-ink" /></Field>
          <Field label="Most you'd pay for shipping"><MoneyInput cents={f.max_shipping_cents} onCents={(c) => setF({ ...f, max_shipping_cents: c ?? 0 })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5">{["USPS", "UPS", "FedEx", "DHL"].map((c) => { const on = f.preferred_carriers.includes(c); return <button key={c} onClick={() => setF({ ...f, preferred_carriers: on ? f.preferred_carriers.filter((x) => x !== c) : [...f.preferred_carriers, c] })} className={`h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors ${on ? "bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line"}`}>{c}</button>; })}</div>
      </div>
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
          <div key={x.id} className="flex gap-3 rounded-[14px] border border-line p-4">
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
type Conn = { id: string; provider: string; label: string; model: string | null; credential_hint: string | null; status: string; is_default: boolean; fallback_authorized: boolean; last_error: string | null };
const PROVIDERS = { anthropic: { name: "Anthropic", model: "claude-haiku-5-5" }, openai: { name: "OpenAI", model: "" }, gemini: { name: "Google Gemini", model: "" }, openai_compatible: { name: "OpenAI-compatible", model: "" } } as const;
export function AiSettings({ conns, usage, platformAi }: { conns: Conn[]; usage: Record<string, number>; platformAi: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({ provider: "anthropic" as keyof typeof PROVIDERS, label: "", model: "claude-haiku-5-5", baseUrl: "", apiKey: "" });
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await api("/api/ai/connections", { body: { provider: c.provider, label: c.label || PROVIDERS[c.provider].name, model: c.model || null, baseUrl: c.baseUrl || null, apiKey: c.apiKey, makeDefault: true } }); toast.success("Connected. Your agent uses it from now on."); setOpen(false); setC({ ...c, apiKey: "" }); router.refresh(); }
    finally { setBusy(false); }
  }
  async function patch(id: string, body: Record<string, unknown>) { await api(`/api/ai/connections/${id}`, { method: "PATCH", body }); router.refresh(); }
  async function remove(id: string) { await api(`/api/ai/connections/${id}`, { method: "DELETE" }); toast.success("Disconnected"); router.refresh(); }
  return (
    <div className="space-y-5">
      <p className="max-w-[64ch] text-[14px] text-muted">Your agent uses {platformAi ? "Concordly's model" : "built-in rules"} by default. Connect your own provider to use your preferred model and pay for it directly. Keys are encrypted and never shown again.</p>
      {conns.map((x) => (
        <div key={x.id} className="flex flex-wrap items-center gap-4 rounded-[14px] border border-line p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2"><p className="text-[15px] font-semibold">{x.label}</p>{x.is_default && <Chip tone="ink" className="h-5 text-[11px]">In use</Chip>}{x.status !== "active" && <Chip tone="warn" className="h-5 text-[11px]">{x.status}</Chip>}</div>
            <p className="num text-[13px] text-muted">{PROVIDERS[x.provider as keyof typeof PROVIDERS]?.name}, {x.model ?? "default model"}, key {x.credential_hint}{usage[x.id] ? `, ${usage[x.id].toLocaleString()} tokens this month` : ""}</p>
            {x.last_error && <p className="mt-1 text-[12.5px] text-bad">{x.last_error}</p>}
          </div>
          {!x.is_default && <Button size="sm" variant="secondary" onClick={() => patch(x.id, { makeDefault: true })}>Use this</Button>}
          <Button size="sm" variant="ghost" onClick={() => remove(x.id)}>Disconnect</Button>
        </div>
      ))}
      <Button variant="secondary" onClick={() => setOpen(true)}>Connect a provider</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Connect an AI provider" description="We check the key with a tiny test request before saving it.">
        <form onSubmit={add} className="space-y-4">
          <Field label="Provider"><Select value={c.provider} onChange={(e) => { const p = e.target.value as keyof typeof PROVIDERS; setC({ ...c, provider: p, model: PROVIDERS[p].model }); }}>{Object.entries(PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</Select></Field>
          <Field label="Model" hint="Leave blank for the provider's default"><Input value={c.model} onChange={(e) => setC({ ...c, model: e.target.value })} className="num" /></Field>
          {c.provider === "openai_compatible" && <Field label="Base URL"><Input type="url" value={c.baseUrl} onChange={(e) => setC({ ...c, baseUrl: e.target.value })} placeholder="https://…/v1" required /></Field>}
          <Field label="API key"><Input type="password" value={c.apiKey} onChange={(e) => setC({ ...c, apiKey: e.target.value })} required minLength={8} autoComplete="off" className="num" /></Field>
          <Button type="submit" className="w-full" loading={busy}>Test and connect</Button>
        </form>
      </Dialog>
    </div>
  );
}

/* ---------------- Developer keys ---------------- */
type Key = { id: string; name: string; key_prefix: string; scopes: string[]; last_used_at: string | null; expires_at: string | null; revoked_at: string | null; created_at: string };
const SCOPES = [{ v: "read", label: "Read", body: "See listings, missions, negotiations and transactions." }, { v: "listings:write", label: "List items", body: "Create and edit your listings." }, { v: "missions:write", label: "Start missions", body: "Create buying missions in Scout mode." }, { v: "negotiate", label: "Negotiate", body: "Send your agent after listings, steer negotiations." }, { v: "transact", label: "Transact", body: "Confirm handovers and manage returns. Never approves spending." }] as const;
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
      <p className="max-w-[64ch] text-[14px] text-muted">Let an agent you run elsewhere use Concordly through the REST API or MCP. Keys can never raise spending limits, approve purchases or change your settings. <a href="/developers" className="font-medium text-ink underline">Read the docs</a></p>
      {secret && (
        <div className="rounded-[16px] bg-ink p-5 text-white">
          <p className="text-[13px] text-white/60">Copy your key now. You won&apos;t see it again.</p>
          <div className="mt-2 flex items-center gap-2"><code className="num min-w-0 flex-1 truncate rounded-[10px] bg-white/10 px-3 py-2 text-[13px]">{secret}</code>
            <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(secret); setCopied(true); }}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? "Copied" : "Copy"}</Button></div>
          <button onClick={() => { setSecret(null); setCopied(false); }} className="mt-3 text-[13px] text-white/60 hover:text-white">I&apos;ve saved it</button>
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
          <Field label="What it can do">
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
      <div><h3 className="text-[15px] font-semibold">Download your data</h3><p className="mt-1 max-w-[62ch] text-[14px] text-muted">Everything you and your agent created: listings, missions, negotiation transcripts, transactions and memory. Secrets aren&apos;t included.</p>
        <a href="/api/account/export" download className="mt-3 inline-flex h-10 items-center rounded-[10px] border border-line-2 px-4 text-[14px] font-medium hover:border-ink">Download JSON</a></div>
      <div><h3 className="text-[15px] font-semibold">Emergency stop</h3><p className="mt-1 max-w-[62ch] text-[14px] text-muted">{agentStopped ? "Your agent is stopped. Resume it from the top bar." : "Stops your agent, pauses every mission and negotiation, and cancels pending purchases. Paid deliveries keep moving."}</p></div>
      <div className="rounded-[16px] border border-bad/30 p-5"><h3 className="text-[15px] font-semibold text-bad">Delete account</h3><p className="mt-1 max-w-[62ch] text-[14px] text-muted">Removes your profile, agent, listings and memory. Records of completed transactions are kept, anonymized, as the law requires. You can&apos;t delete while a transaction is in progress.</p>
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
