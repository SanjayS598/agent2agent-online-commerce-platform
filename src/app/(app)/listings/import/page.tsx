import Link from "next/link";
import { requirePageUser } from "@/lib/server/auth";
import { CATEGORIES } from "@/lib/catalog";
import { feeFor } from "@/lib/domain/plans";
import { parcelFor, tooBig } from "@/lib/shipping/parcel";
import { PageHeader } from "@/components/ui";
import { ImportListings } from "@/components/app/import-listings";

export const metadata = { title: "Import listings" };

export default async function ImportPage() {
  const user = await requirePageUser();
  const [fee, pickupFee] = await Promise.all([feeFor(user.id), feeFor(user.id, { pickup: true })]);
  return (
    <>
      <Link href="/listings" className="mb-6 inline-block text-[15px] font-bold"><span className="meet-line">My listings</span></Link>
      <PageHeader title="Import listings" description="Bring over what you're already selling on eBay, Facebook or anywhere else. Check each item, add its photos, and put them all up together." />
      <ImportListings userId={user.id} fee={fee} pickupFee={pickupFee} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, ships: !tooBig(parcelFor({ category: c.slug })) }))} />
    </>
  );
}
