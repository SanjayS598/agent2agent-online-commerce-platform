import { requirePageUser , pageAgent } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { CATEGORIES } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { feeBpsForPlan, planFor, usesOwnAi } from "@/lib/domain/plans";
import { emailEnabled } from "@/lib/domain/delivery";
import { LocalTime } from "@/components/local-time";
import { serverEnv } from "@/lib/env";
import { PageHeader, TabLinks } from "@/components/ui";
import { StepUpProvider } from "@/components/settings/step-up";
import { ProfileSettings } from "@/components/settings/profile-settings";
import { AgentSettings, MemorySettings, PermissionSettings } from "@/components/settings/agent-settings";
import { AddressSettings, AiSettings, DataSettings, DeveloperSettings, NotificationSettings } from "@/components/settings/more-settings";

export const metadata = { title: "Settings" };
const TABS = [["profile", "Profile"], ["agent", "Agent"], ["permissions", "Spending"], ["memory", "Memory"], ["notifications", "Notifications"], ["addresses", "Addresses"], ["ai", "AI provider"], ["developer", "API keys"], ["activity", "Activity"], ["data", "Account"]] as const;

const LABEL: Record<string, string> = { max_per_transaction_cents: "Per purchase", daily_limit_cents: "Per day", weekly_limit_cents: "Per week", monthly_limit_cents: "Per month", max_shipping_cents: "Shipping", approval_threshold_cents: "Ask above", max_outstanding_cents: "Promised at once", min_seller_reputation: "Seller rating", auto_purchase_enabled: "Buying without asking", auto_sale_enabled: "Selling without asking", auto_purchase_categories: "Categories it may buy on its own", restricted_categories: "Categories it never buys", default_payment_method_id: "Default card", default_payout_account_id: "Default bank account" };
function describe(before: Record<string, unknown>, after: Record<string, unknown>) {
  const show = (k: string, v: unknown) => k.endsWith("_cents") ? usd(Number(v)) : typeof v === "boolean" ? (v ? "on" : "off") : String(v);
  return Object.keys(LABEL).filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])).map((k) => (Array.isArray(after[k]) || k.endsWith("_id") ? `${LABEL[k]} changed` : `${LABEL[k]} from ${show(k, before[k])} to ${show(k, after[k])}`)).join(", ");
}
function ActivityLog({ events }: { events: { id: string; title: string; detail: string | null; created_at: string }[] }) {
  if (!events.length) return <p className="text-[15px] text-ink-2">Everything your agent does is recorded here.</p>;
  return <ul className="snap space-y-4">{events.map((e) => <li key={e.id} className="grid gap-x-5 sm:grid-cols-[150px_1fr]"><span className="num text-[14px] text-ink-2"><LocalTime at={e.created_at} /></span><span><span className="block text-[15.5px] font-bold">{e.title}</span>{e.detail && <span className="text-[14px] text-ink-2">{e.detail}</span>}</span></li>)}</ul>;
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ tab?: string; connect?: string }> }) {
  const user = await requirePageUser();
  const sp = await searchParams, requested = sp.tab;
  const tab = TABS.find(([k]) => k === requested)?.[0] ?? "agent";
  const agent = await pageAgent(user.id);
  let body: React.ReactNode = null;
  switch (tab) {
    case "profile": { const { data: p } = await db().from("profiles").select("id, display_name, handle, bio, city, region, postal_code, avatar_path, verification_status").eq("id", user.id).single(); body = <ProfileSettings profile={{ ...p!, avatar_url: p!.avatar_path ? `/api/media/${p!.avatar_path}` : null }} />; break; }
    case "agent": body = <AgentSettings agent={agent} />; break;
    case "permissions": { const { data } = await db().from("agent_permissions").select("version, max_per_transaction_cents, daily_limit_cents, weekly_limit_cents, monthly_limit_cents, max_shipping_cents, approval_threshold_cents, max_outstanding_cents, min_seller_reputation, auto_purchase_categories, restricted_categories, auto_purchase_enabled, auto_sale_enabled").eq("user_id", user.id).single(); const { data: log } = await db().from("permission_changes").select("id, before, after, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(15); body = <PermissionSettings key={data!.version} perms={{ ...data!, min_seller_reputation: Number(data!.min_seller_reputation) }} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))} changes={(log ?? []).map((c) => ({ id: c.id, at: c.created_at, what: describe(c.before, c.after) })).filter((c) => c.what)} />; break; }
    case "activity": { const { data } = await db().from("agent_events").select("id, type, title, detail, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(150); body = <ActivityLog events={data ?? []} />; break; }
    case "memory": { const { data } = await db().from("agent_preferences").select("id, kind, value, source").eq("user_id", user.id).order("kind"); body = <MemorySettings prefs={data ?? []} />; break; }
    case "notifications": {
      const [{ data: p }, { data: f }] = await Promise.all([db().from("profiles").select("notification_prefs, auto_add_purchases").eq("id", user.id).single(), db().from("fulfillment_preferences").select("preferred_carriers, delivery_speed, local_preference, pickup_radius_miles, max_shipping_cents").eq("user_id", user.id).maybeSingle()]);
      body = <NotificationSettings autoAdd={p!.auto_add_purchases} emailOn={emailEnabled()} notif={p!.notification_prefs} fulfil={f ?? { preferred_carriers: [], delivery_speed: "standard", local_preference: "either", pickup_radius_miles: 15, max_shipping_cents: 3000 }} />; break;
    }
    case "addresses": { const { data } = await db().from("user_addresses").select("id, kind, label, name, line1, line2, city, region, postal_code, is_default").eq("user_id", user.id).order("created_at"); body = <AddressSettings addresses={data ?? []} defaultName={user.displayName} />; break; }
    case "ai": {
      const since = new Date(); since.setDate(1); since.setHours(0, 0, 0, 0);
      const [{ data: conns }, { data: usage }, plan, ownAi] = await Promise.all([
        db().from("ai_provider_connections").select("id, provider, label, model, base_url, credential_hint, status, is_default, fallback_authorized, last_error").eq("user_id", user.id).order("created_at"),
        db().from("provider_usage").select("connection_id, input_tokens, output_tokens, cost_micros").eq("user_id", user.id).gte("created_at", since.toISOString()),
        planFor(user.id), usesOwnAi(user.id),
      ]);
      const u: Record<string, { tokens: number; micros: number }> = {};
      for (const r of usage ?? []) if (r.connection_id) { const x = (u[r.connection_id] ??= { tokens: 0, micros: 0 }); x.tokens += r.input_tokens + r.output_tokens; x.micros += r.cost_micros; }
      body = <AiSettings conns={conns ?? []} usage={u} platformAi={!!serverEnv.anthropicKey} localAllowed={serverEnv.aiAllowLocalEndpoints} connect={sp.connect} fees={{ plan: feeBpsForPlan(plan) / 100, own: feeBpsForPlan(plan, true) / 100, using: ownAi }} />; break;
    }
    case "developer": { const { data } = await db().from("external_agent_credentials").select("id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at").eq("user_id", user.id).order("created_at", { ascending: false }); body = <DeveloperSettings keys={data ?? []} />; break; }
    case "data": body = <DataSettings agentStopped={agent.status !== "active"} />; break;
  }
  return (
    <StepUpProvider>
      <PageHeader title="Settings" />
      <TabLinks tabs={TABS.map(([k, l]) => ({ href: k === "agent" ? "/settings" : `/settings?tab=${k}`, label: l }))} active={tab === "agent" ? "/settings" : `/settings?tab=${tab}`} />
      <div className="max-w-[760px]">{body}</div>
    </StepUpProvider>
  );
}
