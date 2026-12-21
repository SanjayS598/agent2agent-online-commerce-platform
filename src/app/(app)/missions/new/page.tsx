import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { CATALOG } from "@/lib/catalog";
import { PageHeader } from "@/components/ui";
import { MissionForm } from "@/components/app/mission-form";

export const metadata = { title: "New mission" };

export default async function NewMission({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const { data: owned } = await db().from("inventory_items").select("id, title, product_key, estimated_value_cents").eq("user_id", user.id).is("archived_at", null).order("created_at", { ascending: false });
  const kind = (["buy", "upgrade", "trade", "liquidate"] as const).find((k) => k === sp.kind);
  return (
    <>
      <PageHeader title="New mission" description="Tell your agent the goal and the limits. It works on it until it's done, and asks you before anything you haven't allowed." />
      <MissionForm products={CATALOG.map((p) => ({ key: p.key, title: p.title, refCents: p.refCents }))} owned={owned ?? []} initial={{ kind, title: sp.title, productKey: sp.productKey, item: sp.item }} />
    </>
  );
}
