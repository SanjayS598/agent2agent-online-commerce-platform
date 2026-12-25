import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { CATEGORIES, SUBCATEGORIES } from "@/lib/catalog";
import { feeFor } from "@/lib/domain/plans";
import { typicalShipping } from "@/lib/domain/shipping";
import { defaultBox, defaultWeight, parcelFor } from "@/lib/shipping/parcel";
import { mediaUrl } from "@/lib/server/queries";
import { Button, PageHeader } from "@/components/ui";
import { ListingForm, type ListingPrefill } from "@/components/app/listing-form";

export const metadata = { title: "New listing" };
const UUID = /^[0-9a-f-]{36}$/;

export default async function NewListing({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const [feeRate, pickupRate, { data: me }, item, mission] = await Promise.all([
    feeFor(user.id), feeFor(user.id, { pickup: true }), db().from("profiles").select("postal_code").eq("id", user.id).single(),
    sp.item && UUID.test(sp.item) ? db().from("inventory_items").select("id, title, category, subcategory, condition, product_key, brand, specs").eq("id", sp.item).eq("user_id", user.id).maybeSingle().then((r) => r.data) : null,
    sp.mission && UUID.test(sp.mission) ? db().from("missions").select("id, title").eq("id", sp.mission).eq("user_id", user.id).eq("kind", "upgrade").maybeSingle().then((r) => r.data) : null,
  ]);
  const [{ data: media }, ship] = await Promise.all([
    item ? db().from("inventory_media").select("storage_path, url").eq("item_id", item.id).eq("kind", "image").order("position") : { data: [] },
    Promise.all(CATEGORIES.map(async (c) => [c.slug, await typicalShipping(me?.postal_code ?? null, parcelFor({ category: c.slug }))] as const)),
  ]);
  const min = Number(sp.min);
  const prefill: ListingPrefill = {
    ...(item ? { itemId: item.id, title: item.title, category: item.category, subcategory: item.subcategory, condition: item.condition, productKey: item.product_key, brand: item.brand, specs: item.specs ?? {}, images: (media ?? []).map(mediaUrl).filter(Boolean) as string[] } : { title: sp.title?.slice(0, 120) }),
    minNetCents: Number.isInteger(min) && min > 0 ? min : null, ...(mission ? { missionId: mission.id, missionTitle: mission.title } : {}),
  };
  return (
    <>
      <PageHeader title="Sell something" description="You write the listing. Once it's published, your agent deals with buyers' agents: questions, offers, payment and shipping." actions={sp.item || sp.mission ? undefined : <Button variant="secondary" href="/listings/import">Import from another site</Button>} />
      <ListingForm prefill={prefill} feeRate={feeRate} pickupRate={pickupRate} shipping={Object.fromEntries(ship)} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, questions: c.questions, subs: SUBCATEGORIES[c.slug] ?? [], box: defaultBox(c.slug), pounds: Math.round(defaultWeight(c.slug) / 1.6) / 10 }))} />
    </>
  );
}
