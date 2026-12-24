import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { listingCardsByIds } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { PageHeader } from "@/components/ui";
import { WishlistGrid } from "@/components/app/wishlist-client";

export const metadata = { title: "Wishlist" };

export default async function Wishlist() {
  const user = await requirePageUser();
  const { data } = await db().from("wishlist_items").select("id, title, listing_id, product_key, target_cents, baseline_cents, last_price_cents, last_value_cents, last_alert").eq("user_id", user.id).eq("status", "watching").order("created_at", { ascending: false }).limit(200);
  const cards = new Map((await listingCardsByIds((data ?? []).map((w) => w.listing_id).filter(Boolean) as string[])).map((c) => [c.id, c]));
  return (
    <>
      <PageHeader title="Wishlist" description="Things you'd like, at a price you'd like. Your agent watches so you don't have to." />
      <WishlistGrid items={(data ?? []).map((w) => { const c = w.listing_id ? cards.get(w.listing_id) : undefined; return { id: w.id, title: w.title, listingId: w.listing_id, listingStatus: c?.status ?? null, image: c?.image ?? catalogImage(w.product_key), targetCents: w.target_cents, baselineCents: w.baseline_cents, priceCents: c?.status === "active" ? c.price_cents : w.last_price_cents, valueCents: w.last_value_cents, alert: w.last_alert }; })} />
    </>
  );
}
