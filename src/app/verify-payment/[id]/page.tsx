import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { ThreeDS } from "./challenge";

export const metadata = { title: "Verify payment", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: t } = await db().from("transactions").select("id, item_title, total_cents, status, buyer_user_id").eq("id", id).maybeSingle();
  if (!t || t.buyer_user_id !== user.id) notFound();
  return <ThreeDS id={t.id} title={t.item_title} amount={usd(t.total_cents)} pending={t.status === "PAYMENT_AUTHENTICATION_REQUIRED"} />;
}
