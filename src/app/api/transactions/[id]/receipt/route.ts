import { route, notFound } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import type { Transaction } from "@/lib/domain/types";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const date = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : "Not yet");

/** A printable receipt, showing each side only its own figures. */
export const GET = route({}, async ({ userId, params }) => {
  const { data } = await db().from("transactions").select("*").eq("id", params.id).maybeSingle();
  const t = data as Transaction | null;
  if (!t || (t.buyer_user_id !== userId && t.seller_user_id !== userId)) throw notFound("Transaction");
  const buyer = t.buyer_user_id === userId, payer = (t.terms as { shipping_paid_by?: string }).shipping_paid_by ?? "buyer";
  const buyerShip = t.total_cents - t.price_cents - t.tax_cents - t.buyer_fee_cents, sellerShip = t.price_cents - t.platform_fee_cents - t.seller_net_cents;
  const rows: [string, string][] = buyer
    ? [["Item", usd(t.price_cents)], ["Shipping", t.delivery_method === "pickup" ? "Local pickup" : buyerShip ? usd(buyerShip) : "Paid by seller"], ["Sales tax", usd(t.tax_cents)], ["Platform fee", usd(0)], ["Total paid", usd(t.total_cents)]]
    : [["Item", usd(t.price_cents)], ["Platform fee", `-${usd(t.platform_fee_cents)}`], ["Shipping you covered", sellerShip ? `-${usd(sellerShip)}` : payer === "buyer" ? "Paid by buyer" : usd(0)], ["Your proceeds", usd(t.seller_net_cents)]];
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Receipt ${esc(t.reference)}</title><style>body{font:16px/1.5 Archivo,Helvetica,Arial,sans-serif;color:#000;max-width:620px;margin:48px auto;padding:0 24px}h1{font-size:34px;font-weight:800;margin:0 0 4px}p{margin:0;color:#4a5068}table{width:100%;border-collapse:collapse;margin:32px 0}td{padding:12px 0;border-top:1px solid #dfe2ec}td:last-child{text-align:right;font-variant-numeric:tabular-nums}tr:last-child td{border-top:3px solid #000;font-weight:800;font-size:20px}@media print{body{margin:0 auto}}</style><h1>${buyer ? "Receipt" : "Sale statement"}</h1><p>Amidly, reference ${esc(t.reference)}</p><p>${esc(t.item_title)}</p><p>Paid ${esc(date(t.paid_at))}${t.status === "REFUNDED" ? ", refunded" : t.completed_at ? `, completed ${esc(date(t.completed_at))}` : ""}</p>${t.is_simulated ? "<p><strong>Sandbox transaction. No real money moved.</strong></p>" : ""}<table>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `attachment; filename="amidly-${t.reference.replace(/[^\w-]/g, "")}.html"`, "cache-control": "private, no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } });
});
