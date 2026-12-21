import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageAdmin } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { Chip } from "@/components/ui";
import { RoleControl, SignOutUser, UserModeration } from "@/components/app/admin-client";
import { TX_STATUS } from "@/components/app/tx-status";

export const metadata = { title: "User" };
const date = (d: string | null | undefined) => d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Never";
const METHOD: Record<string, string> = { email: "Email and password", google: "Google", apple: "Apple", chatgpt: "ChatGPT" };

export default async function AdminUser({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePageAdmin();
  if (admin.role !== "admin") notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: p } = await db().from("profiles").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [{ data: authUser }, { data: agent }, { data: ids }, { data: txs }, { data: listings }, { data: missions }, { data: audit }, { data: perms }] = await Promise.all([
    db().auth.admin.getUserById(id),
    db().from("agents").select("name, autonomy_mode, status, pause_reason, reputation_score, completed_transactions").eq("user_id", id).eq("kind", "platform").maybeSingle(),
    db().from("oauth_identities").select("provider, email, created_at, last_login_at").eq("user_id", id),
    db().from("transactions").select("id, reference, item_title, total_cents, price_cents, status, buyer_user_id, created_at").or(`buyer_user_id.eq.${id},seller_user_id.eq.${id}`).order("created_at", { ascending: false }).limit(20),
    db().from("listings").select("id, title, price_cents, status, flagged").eq("seller_user_id", id).order("created_at", { ascending: false }).limit(12),
    db().from("missions").select("id, title, status").eq("user_id", id).order("created_at", { ascending: false }).limit(8),
    db().from("admin_audit").select("id, action, detail, created_at, profiles:admin_user_id(display_name)").eq("target_id", id).order("created_at", { ascending: false }).limit(20),
    db().from("agent_permissions").select("max_per_transaction_cents, monthly_limit_cents").eq("user_id", id).maybeSingle(),
  ]);
  const u = authUser.user;
  const methods = [...new Set([...((u?.app_metadata?.providers as string[] | undefined) ?? []), ...(ids ?? []).map((i) => i.provider)])];
  const bought = (txs ?? []).filter((t) => t.buyer_user_id === id && t.status === "COMPLETED").reduce((s, t) => s + t.total_cents, 0);
  const sold = (txs ?? []).filter((t) => t.buyer_user_id !== id && t.status === "COMPLETED").reduce((s, t) => s + t.price_cents, 0);
  const facts: [string, React.ReactNode][] = [
    ["Email", u?.email ?? "None"], ["Signs in with", methods.map((m) => METHOD[m] ?? m).join(", ") || "Email and password"],
    ["Joined", date(p.created_at)], ["Last signed in", date(u?.last_sign_in_at)],
    ["Location", [p.city, p.region, p.postal_code].filter(Boolean).join(", ") || "Not set"], ["Onboarding", p.onboarding_completed_at ? "Finished" : "Not finished"],
    ["Agent", agent ? `${agent.name}, ${agent.autonomy_mode} mode${agent.status !== "active" ? `, ${agent.status}` : ""}` : "None"],
    ["Spending limits", perms ? `${usd(perms.max_per_transaction_cents)} per purchase, ${usd(perms.monthly_limit_cents)} a month` : "Not set"],
  ];
  return (
    <div className="max-w-[1040px]">
      <Link href="/admin?tab=users" className="mb-6 inline-block text-[13.5px] font-medium text-muted hover:text-ink">Users</Link>
      <header className="flex flex-wrap items-start gap-5">
        <span className="grid size-14 place-items-center rounded-full bg-ink text-[22px] font-semibold text-white">{(p.display_name || u?.email || "?")[0].toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[34px] leading-tight">{p.display_name || "Unnamed"}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5">{p.role !== "user" && <Chip tone="ink">{p.role}</Chip>}{p.suspended_at && <Chip tone="bad">Suspended {date(p.suspended_at)}</Chip>}{p.is_seeded && <Chip>demo</Chip>}{id === admin.id && <Chip tone="bid">You</Chip>}</div>
        </div>
        {id !== admin.id && <div className="flex flex-wrap gap-2"><SignOutUser id={id} />{p.role !== "admin" && <UserModeration id={id} suspended={!!p.suspended_at} />}</div>}
      </header>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="space-y-10">
          <section>
            <h2 className="wide mb-3 text-[17px] font-semibold">Role</h2>
            <RoleControl id={id} role={p.role} self={id === admin.id} />
          </section>
          <section>
            <h2 className="wide mb-3 text-[17px] font-semibold">Transactions</h2>
            {!txs?.length ? <p className="text-[14px] text-muted">No transactions.</p> : (
              <ul className="divide-y divide-line border-y border-line">{txs.map((t) => { const st = TX_STATUS[t.status] ?? { label: t.status, tone: "neutral" as const }; return (
                <li key={t.id}><Link href={`/admin/transactions/${t.id}`} className="-mx-3 flex items-center gap-4 rounded-[12px] px-3 py-2.5 hover:bg-surface">
                  <span className={`w-12 text-[12.5px] font-medium ${t.buyer_user_id === id ? "text-bid" : "text-ask"}`}>{t.buyer_user_id === id ? "Bought" : "Sold"}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px]">{t.item_title}</span><Chip tone={st.tone}>{st.label}</Chip><span className="num w-20 text-right text-[14px]">{usd(t.total_cents)}</span>
                </Link></li>); })}</ul>)}
          </section>
          <section>
            <h2 className="wide mb-3 text-[17px] font-semibold">Listings</h2>
            {!listings?.length ? <p className="text-[14px] text-muted">No listings.</p> : (
              <ul className="divide-y divide-line border-y border-line">{listings.map((l) => (
                <li key={l.id}><Link href={`/marketplace/${l.id}`} className="-mx-3 flex items-center gap-4 rounded-[12px] px-3 py-2.5 hover:bg-surface"><span className="min-w-0 flex-1 truncate text-[14px]">{l.title}</span><Chip tone={l.flagged ? "bad" : l.status === "active" ? "good" : "neutral"}>{l.flagged ? "Taken down" : l.status}</Chip><span className="num w-20 text-right text-[14px]">{usd(l.price_cents)}</span></Link></li>))}</ul>)}
          </section>
          <section>
            <h2 className="wide mb-3 text-[17px] font-semibold">Missions</h2>
            {!missions?.length ? <p className="text-[14px] text-muted">No missions.</p> : (
              <ul className="divide-y divide-line border-y border-line">{missions.map((m) => <li key={m.id} className="flex items-center gap-4 py-2.5"><span className="min-w-0 flex-1 truncate text-[14px]">{m.title}</span><Chip>{m.status.toLowerCase().replace(/_/g, " ")}</Chip></li>)}</ul>)}
          </section>
        </div>
        <aside className="space-y-8">
          <dl className="divide-y divide-line rounded-[16px] border border-line">{facts.map(([k, v]) => <div key={k} className="px-4 py-3"><dt className="text-[12.5px] text-muted">{k}</dt><dd className="mt-0.5 break-words text-[14px]">{v}</dd></div>)}</dl>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[16px] border border-line p-4"><p className="text-[12.5px] text-muted">Spent</p><p className="num mt-1 text-[20px] font-semibold">{usd(bought)}</p></div>
            <div className="rounded-[16px] border border-line p-4"><p className="text-[12.5px] text-muted">Sold</p><p className="num mt-1 text-[20px] font-semibold">{usd(sold)}</p></div>
          </div>
          <section>
            <h2 className="wide mb-3 text-[15px] font-semibold">Staff actions on this account</h2>
            {!audit?.length ? <p className="text-[13.5px] text-muted">None yet.</p> : (
              <ul className="space-y-2.5 text-[13.5px]">{audit.map((a) => <li key={a.id}><span className="font-medium">{a.action.replace(/_/g, " ")}</span>{(a.detail as { to?: string })?.to ? ` to ${(a.detail as { to: string }).to}` : ""}<span className="block text-[12.5px] text-muted">{(a.profiles as unknown as { display_name: string })?.display_name}, {date(a.created_at)}</span></li>)}</ul>)}
          </section>
        </aside>
      </div>
    </div>
  );
}
