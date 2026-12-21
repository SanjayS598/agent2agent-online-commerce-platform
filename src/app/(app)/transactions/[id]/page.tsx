import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, MapPin, Package, Printer } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { imagesFor } from "@/lib/server/queries";
import { catalogImage } from "@/lib/catalog";
import { usd } from "@/lib/money";
import { cn } from "@/lib/cn";
import { Button, Chip, Panel } from "@/components/ui";
import { TX_STATUS } from "@/components/app/tx-status";
import { BuyerActions, HandoverEntry, ReviewForm, SellerActions } from "@/components/app/tx-actions";

type Ship = { id: string; method: string; carrier: string | null; service: string | null; tracking_number: string | null; status: string; pickup_location: { label: string; line1?: string; city?: string; region?: string } | null; pickup_at: string | null; packaging_instructions: string | null; eta: string | null; events: { at: string; status: string; detail?: string }[] };
const fmt = (d: string | null) => d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

export default async function TxPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: t } = await db().from("transactions").select("*, listings(item_id, product_key)").eq("id", id).maybeSingle();
  if (!t || (t.buyer_user_id !== user.id && t.seller_user_id !== user.id)) notFound();
  const role: "buyer" | "seller" = t.buyer_user_id === user.id ? "buyer" : "seller";
  const li = t.listings as unknown as { item_id: string; product_key: string | null };
  const [{ data: ship }, { data: returns }, { data: dispute }, { data: review }, { data: payout }, { data: approval }, imgs, { data: label }] = await Promise.all([
    db().from("shipments").select("id, method, carrier, service, tracking_number, status, pickup_location, pickup_at, packaging_instructions, eta, events").eq("transaction_id", t.id).maybeSingle(),
    db().from("returns").select("id, status, reason, created_at").eq("transaction_id", t.id).order("created_at"),
    db().from("disputes").select("id, status, reason, resolution").eq("transaction_id", t.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db().from("reviews").select("id, rating").eq("transaction_id", t.id).eq("reviewer_user_id", user.id).maybeSingle(),
    role === "seller" ? db().from("payouts").select("amount_cents, status, available_at").eq("transaction_id", t.id).maybeSingle() : Promise.resolve({ data: null }),
    db().from("approvals").select("id, kind").eq("transaction_id", t.id).eq("user_id", user.id).eq("status", "pending").maybeSingle(),
    imagesFor([li.item_id]),
    db().from("shipping_labels").select("id").eq("kind", "outbound").in("shipment_id", [(await db().from("shipments").select("id").eq("transaction_id", t.id).maybeSingle()).data?.id ?? "00000000-0000-0000-0000-000000000000"]).maybeSingle(),
  ]);
  const s = TX_STATUS[t.status] ?? { label: t.status, tone: "neutral" as const };
  const sh = ship as Ship | null;
  const img = imgs.get(li.item_id) ?? catalogImage(li.product_key);
  const pickup = t.delivery_method === "pickup";
  const order = ["PENDING_AUTHORIZATION", "PAID", "AWAITING_FULFILLMENT", "SHIPPED", "DELIVERED", "COMPLETED"];
  const reached = (st: string) => { const i = order.indexOf(t.status === "PENDING_PAYMENT" || t.status === "PAYMENT_AUTHENTICATION_REQUIRED" ? "PENDING_AUTHORIZATION" : t.status); return i >= order.indexOf(st); };
  const steps = [
    { k: "PENDING_AUTHORIZATION", label: "Deal agreed", at: t.created_at },
    { k: "PAID", label: "Paid", at: t.paid_at },
    { k: "SHIPPED", label: pickup ? "Handed over" : "Shipped", at: t.shipped_at },
    { k: "DELIVERED", label: pickup ? "Inspected" : "Delivered", at: t.delivered_at },
    { k: "COMPLETED", label: role === "seller" ? "Paid out" : "Complete", at: t.completed_at },
  ];
  const ended = ["CANCELED", "REFUNDED"].includes(t.status);
  const deliveredDays = t.delivered_at ? (Date.now() - new Date(t.delivered_at).getTime()) / 864e5 : null;
  const canReturn = role === "buyer" && ["DELIVERED", "COMPLETED"].includes(t.status) && deliveredDays != null && deliveredDays <= 14 && !(returns ?? []).some((r) => !["rejected", "canceled"].includes(r.status));
  const canCancel = role === "buyer" && ["PENDING_AUTHORIZATION", "PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED", "PAID", "AWAITING_FULFILLMENT"].includes(t.status) && !(sh && ["in_transit", "handed_over", "delivered"].includes(sh.status));

  const lines: [string, string, boolean?][] = role === "buyer"
    ? [["Price", usd(t.price_cents)], ["Shipping", t.shipping_cents ? usd(t.shipping_cents) : pickup ? "Pickup" : "Free"], ["Tax", usd(t.tax_cents)], ...(t.buyer_fee_cents ? [["Service fee", usd(t.buyer_fee_cents)] as [string, string]] : []), ["Total", usd(t.total_cents), true]]
    : [["Sale price", usd(t.price_cents)], ["Platform fee", `−${usd(t.platform_fee_cents)}`], ...(t.terms?.shipping_payer === "seller" && t.shipping_cents ? [["Shipping", `−${usd(t.shipping_cents)}`] as [string, string]] : []), ["You receive", usd(t.seller_net_cents), true]];

  return (
    <div>
      <Link href="/transactions" className="mb-6 inline-block text-[13.5px] font-medium text-muted hover:text-ink">Transactions</Link>
      <div className="flex flex-wrap items-center gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img && <img src={img} alt="" className="size-20 rounded-[16px] object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="num text-[13px] text-muted">{role === "buyer" ? "Purchase" : "Sale"} {t.reference}{t.is_simulated ? ", sandbox" : ""}</p>
          <h1 className="display mt-0.5 text-[28px] sm:text-[36px]">{t.item_title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2"><Chip tone={s.tone} live={s.live}>{s.label}</Chip>{t.status_reason && <span className="text-[13px] text-muted">{t.status_reason}</span>}</div>
        </div>
        {t.negotiation_id && <Button variant="secondary" href={`/negotiations/${t.negotiation_id}`}>See the negotiation</Button>}
      </div>

      {!ended && (
        <ol className="mt-10 grid grid-cols-5 gap-2">
          {steps.map((st) => { const done = reached(st.k); return (
            <li key={st.k}>
              <div className={cn("h-1 rounded-full transition-colors", done ? "bg-ink" : "bg-line")} />
              <p className={cn("mt-2.5 flex items-center gap-1.5 text-[13px] font-medium", !done && "text-faint")}>{done && <Check className="size-3.5" />}{st.label}</p>
              <p className="num text-[12px] text-muted">{done ? fmt(st.at) : ""}</p>
            </li>); })}
        </ol>
      )}

      {approval && (
        <Panel className="mt-8 flex flex-wrap items-center justify-between gap-4 border-warn/40 bg-warn-soft p-5">
          <p className="text-[14.5px] font-medium">{approval.kind === "payment_authentication" ? "Your bank needs you to confirm this payment." : "This deal is waiting for your approval."}</p>
          {approval.kind === "payment_authentication" ? <Button href={`/sandbox/3ds/${t.id}`}>Verify payment</Button> : <Button href="/home">Review on Home</Button>}
        </Panel>
      )}

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          {sh && (
            <section>
              <h2 className="wide mb-4 text-[19px] font-semibold">{sh.method === "pickup" ? "Pickup" : "Delivery"}</h2>
              {sh.method === "pickup" ? (
                <div className="space-y-4">
                  <div className="flex gap-3 rounded-[14px] border border-line p-4">
                    <MapPin className="mt-0.5 size-5 shrink-0" />
                    <div><p className="text-[15px] font-semibold">{sh.pickup_location?.label}</p><p className="text-[13.5px] text-muted">{[sh.pickup_location?.line1, sh.pickup_location?.city].filter(Boolean).join(", ")}</p>{sh.pickup_at && <p className="num mt-1 text-[13.5px] font-medium">{fmt(sh.pickup_at)}</p>}</div>
                  </div>
                  {role === "buyer" && t.confirmation_code && sh.status !== "handed_over" && (
                    <div className="rounded-[16px] bg-ink p-6 text-white">
                      <p className="text-[13px] text-white/60">Your handover code</p>
                      <p className="num wide mt-1 text-[44px] font-semibold tracking-[0.18em]">{t.confirmation_code}</p>
                      <p className="mt-2 max-w-[44ch] text-[13px] leading-relaxed text-white/70">Inspect the item first. Give this code to the seller only when you&apos;re happy with it. That&apos;s what releases their payment.</p>
                    </div>
                  )}
                  {role === "seller" && sh.status === "pickup_scheduled" && t.status === "AWAITING_FULFILLMENT" && (<div><p className="mb-2 text-[13.5px] text-muted">{sh.packaging_instructions}</p><HandoverEntry id={t.id} /></div>)}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-line p-4">
                    <Package className="size-5" />
                    <div className="flex-1"><p className="text-[15px] font-semibold">{sh.carrier ?? "Carrier"} {sh.service}</p>{sh.tracking_number && <Link href={`/track/${sh.tracking_number}`} className="num text-[13.5px] text-muted underline-offset-2 hover:underline">{sh.tracking_number}</Link>}</div>
                    {sh.eta && <p className="num text-[13.5px]">Arrives {new Date(sh.eta).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</p>}
                    {role === "seller" && label && <Button size="sm" variant="secondary" href={`/labels/${label.id}`}><Printer className="size-3.5" />Print label</Button>}
                  </div>
                  {role === "seller" && sh.packaging_instructions && ["label_created", "pickup_scheduled"].includes(sh.status) && <p className="rounded-[12px] bg-surface px-4 py-3 text-[13.5px] text-ink-2">{sh.packaging_instructions}</p>}
                  {sh.status === "pending" && <p className="text-[13.5px] text-muted">Waiting for {role === "seller" ? "your" : "the seller's"} shipping address before buying a label.{role === "seller" && <Link href="/settings?tab=addresses" className="ml-1 font-medium text-ink underline">Add one</Link>}</p>}
                </div>
              )}
              {sh.events?.length > 0 && (
                <ol className="mt-5 space-y-3 border-l border-line pl-5">
                  {[...sh.events].reverse().map((e, i) => (
                    <li key={i} className="relative"><span className={cn("absolute -left-[24.5px] top-1.5 size-2 rounded-full ring-4 ring-paper", i === 0 ? "bg-ink" : "bg-line-2")} />
                      <p className="text-[14px] font-medium capitalize">{e.status.replace(/_/g, " ")}</p>{e.detail && <p className="text-[13px] text-muted">{e.detail}</p>}<p className="num text-[12px] text-faint">{fmt(e.at)}</p></li>
                  ))}
                </ol>
              )}
            </section>
          )}
          {dispute && (
            <section className="rounded-[16px] border border-bad/30 bg-bad-soft p-5">
              <p className="text-[15px] font-semibold">Dispute: {dispute.reason}</p>
              <p className="mt-1 text-[13.5px] text-ink-2">{dispute.resolution ?? (dispute.status === "open" ? "A person on our team is reviewing it. Payouts are on hold until it's settled." : dispute.status.replace(/_/g, " "))}</p>
            </section>
          )}
          {!ended && (
            <section>
              {role === "buyer" ? <BuyerActions id={t.id} status={t.status} canReturn={canReturn} canCancel={canCancel} /> : <SellerActions id={t.id} status={t.status} returns={returns ?? []} />}
            </section>
          )}
          {t.status === "COMPLETED" && !review && <section><h2 className="wide mb-3 text-[19px] font-semibold">Leave a review</h2><ReviewForm id={t.id} role={role} /></section>}
          {review && <p className="text-[13.5px] text-muted">You rated this {review.rating} out of 5.</p>}
        </div>

        <aside>
          <Panel className="p-5">
            <h2 className="mb-3 text-[15px] font-semibold">Receipt</h2>
            <dl className="num space-y-2 text-[14px]">
              {lines.map(([k, v, strong]) => <div key={k} className={cn("flex justify-between", strong && "border-t border-line pt-2.5 text-[16px] font-semibold")}><dt className={strong ? "" : "text-muted"}>{k}</dt><dd>{v}</dd></div>)}
            </dl>
            {payout && <p className="num mt-4 rounded-[10px] bg-surface px-3 py-2 text-[13px]">Payout {payout.status === "paid" ? "sent" : payout.status === "held" ? "on hold" : payout.status}{payout.available_at && payout.status !== "paid" ? `, available ${new Date(payout.available_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</p>}
            <p className="mt-4 text-[12px] leading-relaxed text-muted">{t.status === "PENDING_AUTHORIZATION" ? "Nothing is charged until you approve." : t.authorization_mode === "autonomous" ? "Your agent completed this inside the limits you set." : t.authorization_mode === "user_approved" ? "You approved this deal." : ""} {t.is_simulated ? "Sandbox payment: no real money moved." : ""}</p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
