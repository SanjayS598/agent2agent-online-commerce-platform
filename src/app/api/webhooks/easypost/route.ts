import { NextResponse, type NextRequest } from "next/server";
import { createHmac } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { db } from "@/lib/supabase/admin";
import { safeEqual } from "@/lib/security/crypto";
import { applyTracking } from "@/lib/domain/transactions";
import { onCarrierCorrection } from "@/lib/domain/ship-sweep";
import { trackingStatus } from "@/lib/shipping/provider";


/** EasyPost webhook: tracking and carrier corrections. HMAC-SHA256 verified, deduplicated by event id. */
export async function POST(req: NextRequest) {
  const secret = serverEnv.easypostWebhookSecret;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 404 });
  const raw = await req.text();
  const sig = (req.headers.get("x-hmac-signature") ?? "").replace(/^hmac-sha256-hex=/, "");
  const expected = createHmac("sha256", Buffer.from(secret.normalize("NFKD"), "utf8")).update(raw).digest("hex");
  if (!sig || !safeEqual(sig, expected)) return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  const evt = JSON.parse(raw) as { id: string; description: string; result?: { shipment_id?: string; tracking_code?: string; status?: string; tracking_details?: { message?: string }[] } };
  const { error: dup } = await db().from("webhook_events").insert({ id: `ep_${evt.id}`, provider: "easypost", type: evt.description, payload: evt as unknown as object });
  if (dup?.code === "23505") return NextResponse.json({ ok: true, duplicate: true });
  try {
    const tn = evt.result?.tracking_code, status = trackingStatus(evt.result?.status);
    if (evt.description.startsWith("shipment.invoice.")) await onCarrierCorrection(evt.result ?? {});
    else if (evt.description.startsWith("tracker.") && tn && status) {
      const { data: s } = await db().from("shipments").select("transaction_id").eq("tracking_number", tn).maybeSingle();
      if (s) await applyTracking(s.transaction_id, status, evt.result?.tracking_details?.at(-1)?.message);
      else if (["in_transit", "out_for_delivery", "delivered"].includes(status)) {
        const { data: l } = await db().from("shipping_labels").select("id").eq("tracking_number", tn).eq("kind", "return").maybeSingle();
        if (l) await db().from("returns").update({ status: status === "delivered" ? "received" : "in_transit" }).eq("return_label_id", l.id).in("status", ["label_issued", "in_transit"]);
      }
    }
  } catch (e) {
    // Forget it was seen, so EasyPost's retry is handled instead of skipped as a duplicate.
    await db().from("webhook_events").delete().eq("id", `ep_${evt.id}`);
    throw e;
  }
  await db().from("webhook_events").update({ processed_at: new Date().toISOString() }).eq("id", `ep_${evt.id}`);
  return NextResponse.json({ ok: true });
}
