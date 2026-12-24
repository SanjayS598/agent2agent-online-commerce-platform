import { z } from "zod";
import { NextResponse } from "next/server";
import { route, forbidden } from "@/lib/server/http";
import { deleteAccount } from "@/lib/domain/account";
import { verifyPassword } from "@/lib/server/stepup";
import { supabaseServer } from "@/lib/supabase/server";

export const DELETE = route({ rate: [3, 3600], body: z.object({ password: z.string().max(200), confirm: z.literal("DELETE") }) }, async ({ user, userId, body, via }) => {
  if (via !== "session") throw forbidden();
  await verifyPassword(userId, user!.email, body.password);
  await deleteAccount(userId);
  await (await supabaseServer()).auth.signOut();
  return NextResponse.json({ ok: true });
});
