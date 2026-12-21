import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";

export default async function MyProfile() {
  const user = await requirePageUser();
  const { data } = await db().from("profiles").select("handle").eq("id", user.id).single();
  redirect(`/profile/${data?.handle ?? user.id}`);
}
