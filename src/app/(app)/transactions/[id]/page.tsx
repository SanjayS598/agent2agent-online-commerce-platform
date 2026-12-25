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
import { LocalTime } from "@/components/local-time";
import { Swell } from "@/components/swell";
import { DealBurst, Odometer } from "@/components/motion";
import { returnCosts } from "@/lib/domain/transactions";
import { BookCollection, BuyerActions, CoverShipping, HandoverEntry, PickupTime, ReviewForm, SellerActions } from "@/components/app/tx-actions";

type Ship = { id: string; method: string; carrier: string | null; service: string | null; tracking_number: string | null; status: string; pickup_location: { label: string; line1?: string; city?: string; region?: string } | null; pickup_at: string | null; pickup_proposal: { by: string; at: string; place: string | null; note: string | null } | null; packaging_instructions: string | null; eta: string | null; events: { at: string; status: string; detail?: string }[] };
const fmt = (d: string | null) => d ? <LocalTime at={d} /> : "";

export default async function TxPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: t } = await db().from("transactions").select("*, listings(item_id, product_key)").eq("id", id).maybeSingle();
  if (!t || (t.buyer_user_id !== user.id && t.seller_user_id !== user.id)) notFound();
  const role: "buyer" | "seller" = t.buyer_user_id === user.id ? "buyer" : "seller";
  const li = t.listings as unknown as { item_id: string; product_key: string | null };
  const [{ data: ship }, { data: returns }, { data: dispute }, { data: review }, { data: payout }, { data: approval }, imgs, { data: label }] = await Promise.all([
    db().from("shipments").select("id, method, carrier, service, tracking_number, status, pickup_location, pickup_at, pickup_proposal, packaging_instructions, eta, events").eq("transaction_id", t.id).maybeSingle(),
    db().from("returns").select("id, status, reason, created_at, return_label_id").eq("transaction_id", t.id).order("created_at"),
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
  const openReturn = (returns ?? []).find((r) => r.status === "requested"), backLabel = role === "buyer" ? (returns ?? []).find((r) => r.status === "label_issued")?.return_label_id : null;
  const costs = !pickup && (canReturn || (role === "seller" && openReturn)) ? await returnCosts(t) : null;
  const short = Number((t.terms as { shipping_short_cents?: number }).shipping_short_cents ?? 0);
  const canCancel = role === "buyer" && ["PENDING_AUTHORIZATION", "PENDING_PAYMENT", "PAYMENT_AUTHENTICATION_REQUIRED"].includes(t.status);

  // What each side actually paid for shipping, worked out from the totals so a split is shown correctly.
  const buyerShip = t.total_cents - t.price_cents - t.tax_cents - t.buyer_fee_cents, sellerShip = t.price_cents - t.platform_fee_cents - t.seller_net_cents;
  const lines: [string, string, boolean?][] = role === "buyer"
    ? [["Item price", usd(t.price_cents)], ["Shipping", pickup ? "Local pickup" : buyerShip ? usd(buyerShip) : "Paid by seller"], ["Sales tax", usd(t.tax_cents)], ["Platform fee", usd(t.buyer_fee_cents)], ["Total", usd(t.total_cents), true]]
    : [["Item price", usd(t.price_cents)], [`Platform fee${t.price_cents ? ` (${Math.round((t.platform_fee_cents / t.price_cents) * 1000) / 10}%)` : ""}`, `−${usd(t.platform_fee_cents)}`], ["Shipping", pickup ? "Local pickup" : sellerShip ? `−${usd(sellerShip)}` : "Paid by buyer"], ["Your proceeds", usd(t.seller_net_cents), true]];
  const proposal = sh?.pickup_proposal ?? null;
  const pickupOpen = sh?.method === "pickup" && t.status === "AWAITING_FULFILLMENT";

  return (
    <div>
      <Link href="/transactions" className="mb-6 inline-block text-[15px] font-bold"><span className="meet-line">Transactions</span></Link>
      <div className="flex flex-wrap items-center gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img && <img src={img} alt="" className="seam size-24 rounded-[14px] object-cover sm:size-32" />}
        <div className="min-w-0 flex-1 basis-[200px]">
          <p className="num text-[15px] font-semibold text-ink-2">{role === "buyer" ? "Purchase" : "Sale"} {t.reference}</p>
          <h1 className="display mt-1 text-[28px] sm:text-[36px]"><Swell text={t.item_title} /></h1>
          <div className="mt-2 flex flex-wrap items-center gap-2"><Chip tone={s.tone} live={s.live}>{s.label}</Chip>{t.status_reason && <span className="text-[14px] text-ink-2">{t.status_reason}</span>}</div>
        </div>
        {t.negotiation_id && <Button variant="secondary" href={`/negotiations/${t.negotiation_id}`}>See the negotiation</Button>}
      </div>

      {t.status === "COMPLETED" && <div className="relative"><DealBurst id={`tx-${t.id}`} /></div>}
      {!ended && (
        <ol className="mt-10 grid grid-cols-5 gap-2">
          {steps.map((st, i) => { const done = reached(st.k); return (
            <li key={st.k}>
              <div className="h-2.5 overflow-hidden rounded-full bg-line">{done && <div className="fill h-full rounded-full bg-ink" style={{ animationDelay: `${i * 130}ms` }} />}</div>
              <p className={cn("mt-2.5 flex items-center gap-1 text-[12px] font-bold leading-tight sm:text-[15px]", !done && "text-faint")}>{done && <Check className="hidden size-4 sm:block" strokeWidth={3.5} />}{st.label}</p>
              <p className="num hidden text-[13px] text-ink-2 sm:block">{done ? fmt(st.at) : ""}</p>
            </li>); })}
        </ol>
      )}

      {approval && (
        <Panel className="mt-8 flex flex-wrap items-center justify-between gap-4 border-warn/40 bg-warn-soft p-5">
          <p className="text-[17px] font-bold">{approval.kind === "payment_authentication" ? "Your bank needs you to confirm this payment." : "This deal is waiting for your approval."}</p>
          {approval.kind === "payment_authentication" ? <Button href={`/verify-payment/${t.id}`}>Verify payment</Button> : <Button href="/home#approvals">Review it</Button>}
        </Panel>
      )}

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          {sh && !(ended && sh.status === "pending") && (
            <section>
              <h2 className="wide mb-4 text-[20px] font-bold leading-tight">{sh.method === "pickup" ? "Pickup" : "Delivery"}</h2>
              {sh.method === "pickup" ? (
                <div className="space-y-4">
                  <div className="flex gap-3 rounded-[14px] bg-surface p-5">
                    <MapPin className="mt-0.5 size-5 shrink-0" />
                    <div><p className="text-[15px] font-semibold">{sh.pickup_location?.label}</p><p className="text-[13.5px] text-muted">{[sh.pickup_location?.line1, sh.pickup_location?.city].filter(Boolean).join(", ")}</p>{sh.pickup_at && <p className="wide num mt-1.5 text-[20px] font-bold">{fmt(sh.pickup_at)}</p>}</div>
                  </div>
                  {pickupOpen && <PickupTime id={t.id} role={role} proposal={proposal} current={sh.pickup_at} />}
                  {role === "buyer" && t.confirmation_code && sh.status !== "handed_over" && (
                    <div className="lock rounded-[var(--radius-panel)] bg-ink p-7 text-white">
                      <p className="text-[15px] font-semibold text-white/80">Your handover code</p>
                      <p className="display num mt-2 text-[44px] sm:text-[60px]"><Odometer value={t.confirmation_code} className="gap-[.08em]" /></p>
                      <p className="mt-2 max-w-[44ch] text-[14px] leading-relaxed text-white/80">Inspect the item first. Give this code to the seller only when you&apos;re happy with it. That&apos;s what releases their payment.</p>
                    </div>
                  )}
                  {role === "seller" && sh.status === "pickup_scheduled" && t.status === "AWAITING_FULFILLMENT" && (<div><p className="mb-2 text-[13.5px] text-muted">{sh.packaging_instructions}</p><HandoverEntry id={t.id} /></div>)}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-[14px] bg-surface p-5">
                    <Package className="size-5" />
                    <div className="flex-1"><p className="text-[15px] font-semibold">{sh.carrier ?? "Carrier"} {sh.service}</p>{sh.tracking_number && <Link href={`/track/${sh.tracking_number}`} className="num text-[13.5px] text-muted underline-offset-2 hover:underline">{sh.tracking_number}</Link>}</div>
                    {sh.eta && <p className="num text-[13.5px]">Arrives {new Date(sh.eta).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</p>}
                    {role === "seller" && label && <Button size="sm" variant="secondary" href={`/labels/${label.id}`}><Printer className="size-3.5" />Print label</Button>}
                    {role === "seller" && label && sh.status === "label_created" && t.status === "AWAITING_FULFILLMENT" && <BookCollection id={t.id} />}
                    {backLabel && <Button size="sm" href={`/labels/${backLabel}`}><Printer className="size-3.5" />Print return label</Button>}
                  </div>
                  {role === "seller" && sh.packaging_instructions && ["label_created", "pickup_scheduled"].includes(sh.status) && <p className="rounded-[12px] bg-surface px-4 py-3 text-[13.5px] text-ink-2">{sh.packaging_instructions}</p>}
                  {sh.status === "pending" && (short && t.status === "AWAITING_FULFILLMENT" ? (role === "seller" ? <CoverShipping id={t.id} cents={short} netAfter={t.seller_net_cents - short} /> : <p className="text-[13.5px] text-muted">The carrier&apos;s price changed, so the seller is settling the difference. You won&apos;t pay more, and you&apos;re refunded if it isn&apos;t sent.</p>)
                    : <p className="text-[13.5px] text-muted">{t.status !== "AWAITING_FULFILLMENT" ? "The label comes once the payment goes through." : <>Waiting for the label. If {role === "seller" ? "you haven't" : "the seller hasn't"} added a sending address, that comes first.{role === "seller" && <Link href="/settings?tab=addresses" className="ml-1 font-medium text-ink underline">Add one</Link>}</>}</p>)}
                </div>
              )}
              {sh.events?.length > 0 && (
                <ol className="snap mt-6 space-y-4 border-l-[3px] border-line pl-6">
                  {[...sh.events].reverse().map((e, i) => (
                    <li key={i} className="relative"><span className={cn("absolute -left-[32px] top-1 size-[13px] rounded-full ring-4 ring-paper", i === 0 ? "bg-ink" : "bg-line-2")} />
                      <p className="text-[15px] font-bold capitalize">{e.status.replace(/_/g, " ")}</p>{e.detail && <p className="text-[13px] text-muted">{e.detail}</p>}<p className="num text-[13px] text-ink-2">{fmt(e.at)}</p></li>
                  ))}
                </ol>
              )}
            </section>
          )}
          {dispute && (
            <section className="rounded-[14px] bg-bad-soft p-6">
              <p className="text-[15px] font-semibold">Dispute: {dispute.reason}</p>
              <p className="mt-1 text-[13.5px] text-ink-2">{dispute.resolution ?? (dispute.status === "open" ? "A person on our team is reviewing it. Payouts are on hold until it's settled." : dispute.status.replace(/_/g, " "))}</p>
            </section>
          )}
          {!ended && (
            <section>
              {role === "buyer" ? <BuyerActions id={t.id} status={t.status} canReturn={canReturn} canCancel={canCancel} mindChangedCents={costs?.refundIfMindChangedCents ?? null} /> : <SellerActions id={t.id} status={t.status} returns={returns ?? []} returnCents={costs?.sellerCents ?? null} />}
            </section>
          )}
          {t.status === "COMPLETED" && !review && <section><h2 className="wide mb-3 text-[20px] font-bold leading-tight">Leave a review</h2><ReviewForm id={t.id} role={role} /></section>}
          {review && <p className="text-[13.5px] text-muted">You rated this {review.rating} out of 5.</p>}
        </div>

        <aside>
          <div className="lock rounded-[var(--radius-panel)] bg-surface p-6">
            <h2 className="wide mb-4 text-[22px] font-bold">Receipt</h2>
            <dl className="num space-y-2.5 text-[15px]">
              {lines.map(([k, v, strong]) => <div key={k} className={cn("flex justify-between", strong && "wide border-t-[3px] border-ink pt-3.5 text-[22px] font-bold")}><dt className={strong ? "" : "text-ink-2"}>{k}</dt><dd>{v}</dd></div>)}
            </dl>
            {payout && <p className="num mt-4 text-[14px] font-semibold">Payout {payout.status === "paid" ? "sent" : payout.status === "held" ? "on hold" : payout.status}{payout.available_at && payout.status !== "paid" ? `, available ${new Date(payout.available_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</p>}
            <p className="mt-4 text-[13px] leading-relaxed text-ink-2">{t.status === "PENDING_AUTHORIZATION" ? "Nothing is charged until you approve." : t.authorization_mode === "autonomous" ? "Your agent completed this inside the limits you set." : t.authorization_mode === "user_approved" ? "You approved this deal." : ""}</p>
            {t.paid_at && <a href={`/api/transactions/${t.id}/receipt`} download className="mt-4 inline-block text-[15px] font-bold"><span className="meet-line">Download receipt</span></a>}
          </div>
        </aside>
      </div>
    </div>
  );
}
