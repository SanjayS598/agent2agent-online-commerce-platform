import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { deletionChallenge, deletionEndpoint, stillConnected } from "@/lib/marketplaces/ebay";
import { disconnectEbay } from "@/lib/domain/postings";

const off = () => NextResponse.json({ error: "not configured" }, { status: 404 });

/** eBay checks that we own this address before it will send notices. */
export async function GET(req: NextRequest) {
  const token = serverEnv.ebayVerificationToken, code = req.nextUrl.searchParams.get("challenge_code");
  if (!token) return off();
  if (!code || code.length > 200) return NextResponse.json({ error: "missing challenge_code" }, { status: 400 });
  return NextResponse.json({ challengeResponse: deletionChallenge(code, token, deletionEndpoint()) });
}

/**
 * Someone closed their eBay account, so what we hold about it has to go.
 * The notice only tells us where to look: we ask eBay whether the connection still works, and forget it only if it doesn't.
 * A forged notice therefore can't disconnect anyone.
 */
export async function POST(req: NextRequest) {
  if (!serverEnv.ebayVerificationToken) return off();
  const raw = await req.text();
  if (raw.length > 20_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let n: { metadata?: { topic?: string }; notification?: { data?: { userId?: string } } };
  try { n = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const id = n.notification?.data?.userId;
  if (n.metadata?.topic !== "MARKETPLACE_ACCOUNT_DELETION" || typeof id !== "string" || !id) return new NextResponse(null, { status: 204 });
  const { data } = await db().from("marketplace_connections").select("user_id").eq("marketplace", "ebay").eq("external_user_id", id).limit(5);
  for (const c of data ?? []) {
    try { if (!(await stillConnected(c.user_id))) await disconnectEbay(c.user_id); }
    catch (e) { log.error("ebay deletion notice failed", { error: (e as Error).message }); return NextResponse.json({ error: "try again" }, { status: 503 }); }
  }
  return new NextResponse(null, { status: 204 });
}
