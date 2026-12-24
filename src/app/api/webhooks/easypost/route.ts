import { NextResponse, type NextRequest } from "next/server";
import { createHmac } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { safeEqual } from "@/lib/security/crypto";
import { applyTracking } from "@/lib/domain/transactions";

const MAP: Record<string, string> = { pre_transit: "label_created", in_transit: "in_transit", out_for_delivery: "out_for_delivery", delivered: "delivered", return_to_sender: "exception", failure: "exception", error: "exception" };

/** EasyPost tracker webhook — HMAC-SHA256 verified, deduplicated by event id. */
export async function POST(req: NextRequest) {
  const secret = serverEnv.easypostWebhookSecret;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 404 });
  const raw = await req.text();
  const sig = (req.headers.get("x-hmac-signature") ?? "").replace(/^hmac-sha256-hex=/, "");
  const expected = createHmac("sha256", Buffer.from(secret.normalize("NFKD"), "utf8")).update(raw).digest("hex");
  if (!sig || !safeEqual(sig, expected)) return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  const evt = JSON.parse(raw) as { id: string; description: string; result?: { tracking_code?: string; status?: string; tracking_details?: { message?: string }[] } };
  const { error: dup } = await db().from("webhook_events").insert({ id: `ep_${evt.id}`, provider: "easypost", type: evt.description, payload: evt as unknown as object });
  if (dup?.code === "23505") return NextResponse.json({ ok: true, duplicate: true });
  const tn = evt.result?.tracking_code;
  const status = MAP[evt.result?.status ?? ""];
  if (tn && status) {
    const { data: s } = await db().from("shipments").select("transaction_id").eq("tracking_number", tn).maybeSingle();
    if (s) await applyTracking(s.transaction_id, status, evt.result?.tracking_details?.at(-1)?.message);
  }
  await db().from("webhook_events").update({ processed_at: new Date().toISOString() }).eq("id", `ep_${evt.id}`);
  return NextResponse.json({ ok: true });
}
