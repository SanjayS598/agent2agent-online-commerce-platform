import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/admin";

/** Liveness plus a cheap database round trip. Reveals nothing about configuration. */
export async function GET() {
  const t0 = Date.now();
  const { error } = await db().from("feature_flags").select("key", { head: true, count: "exact" });
  return NextResponse.json({ ok: !error, db_ms: Date.now() - t0 }, { status: error ? 503 : 200, headers: { "cache-control": "no-store" } });
}
