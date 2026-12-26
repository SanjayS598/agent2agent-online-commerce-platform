import Link from "next/link";
import { requirePageAdmin } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { usd } from "@/lib/money";
import { Chip, PageHeader, TabLinks } from "@/components/ui";
import { DisputeActions, Flags, ListingModeration, ReportActions, RiskActions, Terms, VerificationActions } from "@/components/app/admin-client";
import { Odometer } from "@/components/motion";
import { TX_STATUS } from "@/components/app/tx-status";

export const metadata = { title: "Admin" };
const TABS = [["overview", "Overview"], ["users", "Users"], ["transactions", "Transactions"], ["disputes", "Disputes"], ["safety", "Trust and safety"], ["listings", "Listings"], ["controls", "Controls"], ["audit", "Audit log"]] as const;
const ADMIN_ONLY = new Set(["users", "controls", "audit"]);
const ago = (d: string) => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

export default async function Admin({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; role?: string }> }) {
  const admin = await requirePageAdmin();
  const sp = await searchParams;
  const visible = TABS.filter(([k]) => admin.role === "admin" || !ADMIN_ONLY.has(k));
  const tab = visible.find(([k]) => k === sp.tab)?.[0] ?? "overview";
  let body: React.ReactNode = null;

  if (tab === "overview") {
    const day = new Date(Date.now() - 864e5).toISOString();
    const head = { count: "exact" as const, head: true };
    const [{ count: users }, { count: listings }, { count: negs }, { count: txDay }, { count: disputes }, { count: dead }, { data: gmv }] = await Promise.all([
      db().from("profiles").select("id", head),
      db().from("listings").select("id", head).eq("status", "active"),
      db().from("negotiations").select("id", head).in("status", ["INITIATED", "ACTIVE", "OFFER_PENDING"]),
      db().from("transactions").select("id", head).gte("created_at", day),
      db().from("disputes").select("id", head).in("status", ["open", "under_review", "awaiting_response"]),
      db().from("event_queue").select("id", head).eq("status", "dead"),
      db().from("transactions").select("price_cents, platform_fee_cents").eq("status", "COMPLETED"),
    ]);
    const month = new Date(); month.setUTCDate(1); month.setUTCHours(0, 0, 0, 0);
    const { data: usage } = await db().from("provider_usage").select("cost_micros, ok").eq("provider", "platform").gte("created_at", month.toISOString());
    const aiOn = !!serverEnv.platformAi;
    const aiCalls = usage?.length ?? 0, aiCost = (usage ?? []).reduce((s, u) => s + Number(u.cost_micros), 0) / 1e6;
    const stats: [string, string, boolean?][] = [["People", String(users ?? 0)], ["Active listings", String(listings ?? 0)], ["Live negotiations", String(negs ?? 0)], ["Deals today", String(txDay ?? 0)], ["Completed volume", usd((gmv ?? []).reduce((s, t) => s + t.price_cents, 0))], ["Platform fees", usd((gmv ?? []).reduce((s, t) => s + t.platform_fee_cents, 0))], ["Open disputes", String(disputes ?? 0), (disputes ?? 0) > 0], ["Failed jobs", String(dead ?? 0), (dead ?? 0) > 0]];
    const { data: events } = await db().from("event_queue").select("type, status, attempts, last_error, created_at").in("status", ["dead", "failed"]).order("created_at", { ascending: false }).limit(10);
    body = (
      <div className="space-y-10">
        <dl className="num grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-4">
          {stats.map(([k, v, warn]) => <div key={k} ><dt className="text-[14px] font-semibold text-ink-2">{k}</dt><dd className={`display mt-1.5 text-[42px] ${warn ? "text-bad" : ""}`}><Odometer value={v} /></dd></div>)}
        </dl>
        <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[14px] bg-surface px-5 py-4">
          <span className="flex items-center gap-2 text-[15.5px] font-bold"><span className={`size-2 rounded-full ${aiOn ? "bg-good" : "bg-faint"}`} />{aiOn ? "AI on" : "AI off"}</span>
          <span className="text-[13.5px] text-muted">{aiOn ? `${serverEnv.modelRoutine === serverEnv.modelComplex ? serverEnv.modelRoutine : `${serverEnv.modelRoutine} and ${serverEnv.modelComplex}`}, low effort` : "Agents use built-in rules. Add OPENAI_API_KEY or ANTHROPIC_API_KEY to turn the AI on."}</span>
          <span className="num ml-auto text-[13.5px] text-muted">{aiCalls.toLocaleString()} calls this month, ${aiCost < 0.01 && aiCost > 0 ? "<0.01" : aiCost.toFixed(2)}</span>
        </section>
        {!!events?.length && <section><h2 className="wide mb-3 text-[25px] font-bold">Jobs that failed</h2><ul className="snap text-[13.5px]">{events.map((e, i) => <li key={i} className="grid grid-cols-[200px_80px_1fr] gap-4 py-2.5"><span className="font-medium">{e.type}</span><span className="num text-muted">{e.attempts} tries</span><span className="truncate text-muted">{e.last_error}</span></li>)}</ul></section>}
      </div>
    );
  }
  if (tab === "disputes") {
    const { data } = await db().from("disputes").select("id, reason, details, status, evidence, created_at, resolution, transactions(id, reference, item_title, total_cents), profiles:opened_by(display_name)").order("created_at", { ascending: false }).limit(50);
    body = !data?.length ? <p className="text-[14px] text-muted">No disputes.</p> : (
      <div className="space-y-3">{data.map((d) => { const t = d.transactions as unknown as { id: string; reference: string; item_title: string; total_cents: number }; const open = ["open", "under_review", "awaiting_response"].includes(d.status); return (
        <div key={d.id} className="rounded-[14px] bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[15px] font-semibold">{d.reason}: {t.item_title}</p><p className="num text-[13px] text-ink-2">{t.reference}, {usd(t.total_cents)}, opened by {(d.profiles as unknown as { display_name: string })?.display_name} {ago(d.created_at)}</p></div><Chip tone={open ? "bad" : "neutral"}>{d.status.replace(/_/g, " ")}</Chip></div>
          <p className="mt-3 max-w-[72ch] text-[14px] text-ink-2">{d.details}</p>
          {(d.evidence as { kind?: string; url?: string }[]).some((e) => e.url) && <div className="mt-3 flex flex-wrap gap-2">{(d.evidence as { url?: string }[]).map((e, i) => e.url && <a key={i} href={e.url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={e.url} alt={`Evidence ${i + 1}`} className="size-24 rounded-[14px] object-cover" /></a>)}</div>}
          {(d.evidence as { text?: string }[]).map((e, i) => e.text && <p key={i} className="mt-2 rounded-[10px] bg-surface px-3 py-2 text-[13px]">{e.text}</p>)}
          {d.resolution && <p className="mt-3 text-[13.5px]"><span className="font-medium">Resolution:</span> {d.resolution}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">{open && <DisputeActions id={d.id} status={d.status} />}<Link href={`/admin?tab=audit&q=${t.id}`} className="text-[13px] text-muted hover:text-ink">History</Link></div>
        </div>); })}</div>
    );
  }
  if (tab === "safety") {
    const [{ data: reports }, { data: risks }, { data: waiting }] = await Promise.all([
      db().from("reports").select("id, kind, details, status, created_at, listing_id, listings(title, flagged), reporter:reporter_user_id(display_name)").in("status", ["open", "reviewing"]).order("created_at").limit(100),
      db().from("risk_flags").select("id, code, score, detail, created_at, listing_id, transaction_id, user_id").eq("status", "open").order("score", { ascending: false }).order("created_at", { ascending: false }).limit(100),
      admin.role === "admin" ? db().from("profiles").select("id, display_name, city, region, created_at").eq("verification_status", "pending").order("updated_at").limit(100) : Promise.resolve({ data: [] }),
    ]);
    const none = (t: string) => <p className="text-[15px] text-ink-2">{t}</p>;
    body = (
      <div className="space-y-14">
        <section><h2 className="wide mb-4 text-[20px] font-bold">Reports</h2>{!reports?.length ? none("No open reports.") : <ul className="snap space-y-2">{reports.map((r) => { const l = r.listings as unknown as { title: string; flagged: boolean } | null; return (
          <li key={r.id} className="flex flex-wrap items-center gap-4 rounded-[14px] bg-surface p-5"><div className="min-w-0 flex-1 basis-[260px]"><p className="text-[16px] font-bold first-letter:uppercase">{r.kind}{l && r.listing_id ? <>: <Link href={`/marketplace/${r.listing_id}`}><span className="meet-line">{l.title}</span></Link></> : ""}</p><p className="mt-1 text-[14.5px] text-ink-2">{r.details || "No details given."}</p><p className="mt-1 text-[13px] text-ink-2">{(r.reporter as unknown as { display_name: string })?.display_name}, {ago(r.created_at)}</p></div>{l && r.listing_id && <ListingModeration id={r.listing_id} flagged={l.flagged} />}<ReportActions id={r.id} /></li>); })}</ul>}</section>
        <section><h2 className="wide mb-4 text-[20px] font-bold">Risk signals</h2>{!risks?.length ? none("Nothing suspicious right now.") : <ul className="snap space-y-2">{risks.map((r) => { const href = r.transaction_id ? `/admin/transactions/${r.transaction_id}` : r.listing_id ? `/marketplace/${r.listing_id}` : r.user_id && admin.role === "admin" ? `/admin/users/${r.user_id}` : null; return (
          <li key={r.id} className="flex flex-wrap items-center gap-4 rounded-[14px] bg-surface p-5"><Chip tone={r.score >= 3 ? "bad" : "warn"}>{r.score >= 3 ? "High" : r.score === 2 ? "Medium" : "Low"}</Chip><div className="min-w-0 flex-1 basis-[240px]"><p className="text-[16px] font-bold first-letter:uppercase">{r.code.replace(/_/g, " ")}</p><p className="text-[14.5px] text-ink-2">{r.detail} {href && <Link href={href} className="font-bold text-ink"><span className="meet-line">Open</span></Link>}</p></div><RiskActions id={r.id} /></li>); })}</ul>}</section>
        {admin.role === "admin" && <section><h2 className="wide mb-4 text-[20px] font-bold">Verification requests</h2>{!waiting?.length ? none("No one is waiting.") : <ul className="snap space-y-2">{waiting.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-4 rounded-[14px] bg-surface p-5"><div className="min-w-0 flex-1"><Link href={`/admin/users/${p.id}`} className="text-[16px] font-bold"><span className="meet-line">{p.display_name || "Unnamed"}</span></Link><p className="text-[14px] text-ink-2">{[p.city, p.region].filter(Boolean).join(", ") || "No location"}, joined {ago(p.created_at)}</p></div><VerificationActions id={p.id} /></li>)}</ul>}</section>}
      </div>
    );
  }
  if (tab === "listings") {
    let q = db().from("listings").select("id, title, price_cents, status, flagged, flag_reason, is_seeded, created_at, profiles:seller_user_id(display_name)").order("flagged", { ascending: false }).order("created_at", { ascending: false }).limit(80);
    if (sp.q) q = q.ilike("title", `%${sp.q.replace(/[%_]/g, "")}%`);
    const { data } = await q;
    body = (
      <ul className="snap">{(data ?? []).map((l) => (
        <li key={l.id} className="flex flex-wrap items-center gap-4 py-3">
          <div className="min-w-0 flex-1"><Link href={`/marketplace/${l.id}`} className="text-[15.5px] font-bold hover:underline">{l.title}</Link><p className="text-[13px] text-ink-2">{(l.profiles as unknown as { display_name: string })?.display_name}, {ago(l.created_at)}{l.flag_reason ? `, flagged: ${l.flag_reason}` : ""}</p></div>
          {l.is_seeded && <Chip>demo</Chip>}<Chip tone={l.flagged ? "bad" : l.status === "active" ? "good" : "neutral"}>{l.flagged ? "Taken down" : l.status}</Chip>
          <span className="num w-20 text-right text-[14px]">{usd(l.price_cents)}</span><ListingModeration id={l.id} flagged={l.flagged} />
        </li>))}</ul>
    );
  }
  if (tab === "users") {
    const [{ data: profiles }, { data: auth }, { data: ids }] = await Promise.all([
      db().from("profiles").select("id, display_name, city, region, role, suspended_at, is_seeded, created_at").order("created_at", { ascending: false }).limit(500),
      db().auth.admin.listUsers({ perPage: 1000 }),
      db().from("oauth_identities").select("user_id, provider"),
    ]);
    const authBy = new Map(auth.users.map((u) => [u.id, u]));
    const chatgpt = new Set((ids ?? []).map((i) => i.user_id));
    const q = (sp.q ?? "").trim().toLowerCase();
    const role = ["user", "support", "admin", "suspended"].includes(sp.role ?? "") ? sp.role : null;
    const rows = (profiles ?? []).map((p) => { const a = authBy.get(p.id); return { ...p, email: a?.email ?? "", lastSeen: a?.last_sign_in_at ?? null, methods: [...new Set([...(a?.app_metadata?.providers as string[] | undefined ?? []), ...(chatgpt.has(p.id) ? ["chatgpt"] : [])])] }; })
      .filter((u) => (!q || u.display_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) && (!role || (role === "suspended" ? !!u.suspended_at : u.role === role)));
    const counts = { all: profiles?.length ?? 0, admin: profiles?.filter((p) => p.role === "admin").length ?? 0, support: profiles?.filter((p) => p.role === "support").length ?? 0, suspended: profiles?.filter((p) => p.suspended_at).length ?? 0 };
    const METHOD: Record<string, string> = { email: "Email", google: "Google", apple: "Apple", chatgpt: "ChatGPT" };
    const filterHref = (r: string | null) => `/admin?tab=users${r ? `&role=${r}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
    body = (
      <div>
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <form action="/admin" className="flex-1 min-w-[240px]"><input type="hidden" name="tab" value="users" />{role && <input type="hidden" name="role" value={role} />}
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Search by name or email" aria-label="Search users" className="h-10 w-full rounded-[var(--radius-control)] border border-line bg-white px-3.5 text-[14px] outline-none focus:border-ink" /></form>
          <nav className="flex gap-1 text-[13.5px]" aria-label="Filter by role">
            {([[null, `Everyone ${counts.all}`], ["admin", `Admins ${counts.admin}`], ["support", `Support ${counts.support}`], ["suspended", `Suspended ${counts.suspended}`]] as const).map(([r, l]) => (
              <Link key={l} href={filterHref(r)} className={`rounded-full px-3 py-1.5 ${role === r ? "bg-ink text-white" : "text-muted hover:bg-surface hover:text-ink"}`}>{l}</Link>))}
          </nav>
        </div>
        {!rows.length ? <p className="py-10 text-center text-[14px] text-muted">No one matches that search.</p> : (
        <ul className="snap">{rows.map((u) => (
          <li key={u.id}>
            <Link href={`/admin/users/${u.id}`} className="-mx-3 flex flex-wrap items-center gap-4 rounded-[16px] px-3 py-3 transition-colors hover:bg-surface">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white">{(u.display_name || u.email || "?")[0].toUpperCase()}</span>
              <div className="min-w-0 flex-1"><p className="truncate text-[15.5px] font-bold">{u.display_name || "Unnamed"}{u.id === admin.id && <span className="ml-2 text-[12.5px] font-normal text-muted">You</span>}</p><p className="truncate text-[13px] text-ink-2">{u.email || "No email"}</p></div>
              <span className="hidden w-32 text-[13px] text-ink-2 md:block">{u.methods.map((m) => METHOD[m] ?? m).join(", ") || "Email"}</span>
              <span className="hidden w-28 text-[13px] text-ink-2 sm:block">{u.lastSeen ? `Seen ${ago(u.lastSeen)}` : "Never signed in"}</span>
              <span className="flex w-36 justify-end gap-1.5">{u.is_seeded && <Chip>demo</Chip>}{u.role !== "user" && <Chip tone="ink">{u.role}</Chip>}{u.suspended_at && <Chip tone="bad">Suspended</Chip>}</span>
            </Link>
          </li>))}</ul>)}
      </div>
    );
  }
  if (tab === "transactions") {
    const { data } = await db().from("transactions").select("id, reference, item_title, total_cents, status, created_at, buyer:buyer_user_id(display_name), seller:seller_user_id(display_name)").order("created_at", { ascending: false }).limit(100);
    body = !data?.length ? <p className="text-[14px] text-muted">No transactions yet.</p> : (
      <ul className="snap">{data.map((t) => { const st = TX_STATUS[t.status] ?? { label: t.status, tone: "neutral" as const }; return (
        <li key={t.id}><Link href={`/admin/transactions/${t.id}`} className="-mx-3 flex flex-wrap items-center gap-4 rounded-[16px] px-3 py-3 transition-colors hover:bg-surface">
          <div className="min-w-0 flex-1"><p className="truncate text-[15.5px] font-bold">{t.item_title}</p><p className="truncate text-[13px] text-ink-2">{(t.seller as unknown as { display_name: string })?.display_name} to {(t.buyer as unknown as { display_name: string })?.display_name}, {t.reference}, {ago(t.created_at)}</p></div>
          <Chip tone={st.tone} live={st.live}>{st.label}</Chip><span className="num w-24 text-right text-[14px]">{usd(t.total_cents)}</span>
        </Link></li>); })}</ul>
    );
  }
  if (tab === "controls") {
    const [{ data: flags }, { data: terms }] = await Promise.all([db().from("feature_flags").select("key, enabled, description").order("key"), db().from("prohibited_terms").select("id, term, reason").order("term")]);
    body = <div className="max-w-[760px] space-y-12"><section><h2 className="wide mb-3 text-[25px] font-bold">Feature flags</h2><Flags flags={flags ?? []} /></section><section><h2 className="wide mb-1 text-[20px] font-bold">Prohibited terms</h2><p className="mb-4 text-[13.5px] text-muted">Listings and missions containing these are refused. Click a term to remove it.</p><Terms terms={terms ?? []} /></section></div>;
  }
  if (tab === "audit") {
    let q = db().from("admin_audit").select("id, action, target_type, target_id, detail, created_at, profiles:admin_user_id(display_name)").order("created_at", { ascending: false }).limit(100);
    if (sp.q && /^[0-9a-f-]{36}$/.test(sp.q)) q = q.eq("target_id", sp.q);
    const { data } = await q;
    body = !data?.length ? <p className="text-[14px] text-muted">No admin actions yet.</p> : (
      <ul className="snap text-[13.5px]">{data.map((a) => (
        <li key={a.id} className="grid grid-cols-[110px_1fr] gap-4 py-2.5 sm:grid-cols-[110px_160px_1fr]"><span className="num text-muted">{ago(a.created_at)}</span><span className="font-medium">{a.action.replace(/_/g, " ")}</span><span className="truncate text-muted">{(a.profiles as unknown as { display_name: string })?.display_name} on {a.target_type} {JSON.stringify(a.detail) !== "{}" ? JSON.stringify(a.detail) : ""}</span></li>))}</ul>
    );
  }
  return (
    <>
      <PageHeader title="Admin" description={admin.role === "support" ? "Support access: disputes, returns and listing review." : "Trust, safety and operations."} />
      <TabLinks tabs={visible.map(([k, l]) => ({ href: k === "overview" ? "/admin" : `/admin?tab=${k}`, label: l }))} active={tab === "overview" ? "/admin" : `/admin?tab=${tab}`} />
      {body}
    </>
  );
}
