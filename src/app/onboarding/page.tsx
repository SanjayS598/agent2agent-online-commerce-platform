import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { CATALOG, CATEGORIES, catalogImage } from "@/lib/catalog";
import { Onboarding } from "@/components/onboarding";

export const metadata = { title: "Set up your agent" };

export default async function Page() {
  const u = await requirePageUser({ onboarded: false });
  if (u.onboarded) redirect("/home");
  const { data } = await db().from("profiles").select("onboarding_step").eq("id", u.id).single();
  return <Onboarding start={data?.onboarding_step ?? 0} name={u.displayName} categories={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))} products={CATALOG.map((p) => ({ key: p.key, title: p.title, brand: p.brand, category: p.category, image: catalogImage(p.key) }))} />;
}
