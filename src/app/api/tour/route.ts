import { route } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

/** Marks the home-screen tour as seen. */
export const POST = route({ rate: [20, 60] }, async ({ userId }) => {
  await db().from("profiles").update({ tour_completed_at: new Date().toISOString() }).eq("id", userId);
  return { ok: true };
});
