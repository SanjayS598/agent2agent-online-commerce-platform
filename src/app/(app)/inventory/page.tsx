import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { imagesFor } from "@/lib/server/queries";
import { CATEGORIES, catalogImage } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { Odometer } from "@/components/motion";
import { PageHeader } from "@/components/ui";
import { InventoryGrid, type Item } from "@/components/app/inventory-grid";

export const metadata = { title: "Inventory" };

export default async function Inventory({ searchParams }: { searchParams: Promise<{ sell?: string; item?: string }> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  if (sp.sell) redirect(`/listings/new?title=${encodeURIComponent(sp.sell)}`);
  const [{ data: items }, { data: listings }, { data: demand }] = await Promise.all([
    db().from("inventory_items").select("id, title, category, condition, product_key, visibility, estimated_value_cents, estimate_confidence, attractive_offer_cents, purchase_price_cents, purchased_at, never_sell, is_seeded").eq("user_id", user.id).is("archived_at", null).order("created_at", { ascending: false }),
    db().from("listings").select("id, item_id").eq("seller_user_id", user.id).in("status", ["active", "reserved", "draft"]),
    db().from("buying_intents").select("product_key").eq("status", "active").eq("is_public_demand", true).neq("user_id", user.id).not("product_key", "is", null),
  ]);
  const imgs = await imagesFor((items ?? []).map((i) => i.id));
  const listingOf = new Map((listings ?? []).map((l) => [l.item_id, l.id]));
  const demandBy = new Map<string, number>(); for (const d of demand ?? []) demandBy.set(d.product_key!, (demandBy.get(d.product_key!) ?? 0) + 1);
  const rows: Item[] = (items ?? []).filter((i) => i.visibility !== "listed" || listingOf.has(i.id)).map((i) => ({ ...i, image: imgs.get(i.id) ?? catalogImage(i.product_key), listing_id: listingOf.get(i.id) ?? null, demand: i.product_key ? demandBy.get(i.product_key) ?? 0 : 0 }));
  const total = rows.reduce((s, i) => s + (i.estimated_value_cents ?? 0), 0);
  return (
    <>
      <PageHeader title="Inventory" description="Everything you own, valued at today's prices. Private until you say otherwise." />
      {total > 0 && <div className="mb-10"><p className="text-[14px] font-semibold text-ink-2">Worth about</p><p className="display mt-1 text-[40px] sm:text-[52px]"><Odometer value={usd(Math.round(total / 100) * 100)} /></p></div>}
      <InventoryGrid items={rows} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))} focus={sp.item} />
    </>
  );
}
