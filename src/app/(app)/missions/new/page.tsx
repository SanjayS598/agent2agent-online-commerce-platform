import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { CATALOG, CATEGORIES } from "@/lib/catalog";
import { findPlace } from "@/lib/places";
import { planFor } from "@/lib/domain/plans";
import { PageHeader } from "@/components/ui";
import { StepUpProvider } from "@/components/settings/step-up";
import { MissionForm } from "@/components/app/mission-form";

export const metadata = { title: "New mission" };

export default async function NewMission({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const [{ data: owned }, { data: listings }, plan, { data: up }, { data: me }] = await Promise.all([
    db().from("inventory_items").select("id, title, product_key, estimated_value_cents").eq("user_id", user.id).eq("never_sell", false).is("archived_at", null).order("created_at", { ascending: false }),
    db().from("listings").select("id, title, price_cents").eq("seller_user_id", user.id).eq("status", "active").order("price_cents", { ascending: false }).limit(50), planFor(user.id),
    sp.plan && /^[0-9a-f-]{36}$/.test(sp.plan) ? db().from("upgrade_plans").select("item_id, target_title").eq("id", sp.plan).eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null }),
    db().from("profiles").select("city, region").eq("id", user.id).single(),
  ]);
  const kind = up ? "upgrade" as const : (["buy", "upgrade", "trade", "liquidate"] as const).find((k) => k === sp.kind);
  const near = findPlace(sp.near)?.label, miles = Math.min(100, Math.max(2, Math.round(Number(sp.miles)) || 25));
  const deadline = sp.deadline && /^\d{4}-\d\d-\d\d$/.test(sp.deadline) ? sp.deadline : undefined;
  return (
    <StepUpProvider>
      <PageHeader title="New mission" description="Tell your agent the goal and the limits. Your agent deals with other agents around the clock, searches other marketplaces when nothing here fits, and asks before anything you haven't allowed." />
      <MissionForm key={kind} pro={plan === "pro"} home={me?.city && me.region ? `${me.city}, ${me.region}` : null} products={CATALOG.map((p) => ({ key: p.key, title: p.title, refCents: p.refCents, category: p.category }))} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, questions: c.questions }))} owned={owned ?? []} listings={listings ?? []}
        initial={{ kind, title: up?.target_title ?? sp.title, productKey: sp.productKey, item: up?.item_id ?? sp.item, deadline, near, miles }} />
    </StepUpProvider>
  );
}
