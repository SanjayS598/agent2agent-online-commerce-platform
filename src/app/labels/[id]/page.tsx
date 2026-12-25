import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { PrintButton } from "./print";

export const metadata = { title: "Shipping label", robots: { index: false } };
type Addr = { name?: string; line1?: string; line2?: string | null; city?: string; region?: string; postal_code?: string };

/** Printable 4x6 label. Only the seller (or the buyer for a return label) can open it. */
export default async function Label({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: l } = await db().from("shipping_labels").select("id, kind, carrier, service, tracking_number, label_url, is_test, shipments(from_address, to_address, transactions(buyer_user_id, seller_user_id, reference, item_title))").eq("id", id).maybeSingle();
  const sh = l?.shipments as unknown as { from_address: Addr; to_address: Addr; transactions: { buyer_user_id: string; seller_user_id: string; reference: string; item_title: string } } | undefined;
  if (!l || !sh) notFound();
  const owner = l.kind === "return" ? sh.transactions.buyer_user_id : sh.transactions.seller_user_id;
  if (owner !== user.id) notFound();
  const [from, to] = l.kind === "return" ? [sh.to_address, sh.from_address] : [sh.from_address, sh.to_address];
  const A = ({ a }: { a: Addr }) => <p className="text-[13px] leading-snug">{a?.name}<br />{a?.line1}{a?.line2 ? <>, {a.line2}</> : null}<br />{a?.city}, {a?.region} {a?.postal_code}</p>;
  if (l.label_url?.startsWith("https://")) return (
    <div className="grid min-h-dvh place-items-center bg-surface p-6 print:block print:bg-white print:p-0">
      <div>
        {/* The carrier's own label, untouched: its barcode is what makes it valid postage. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={l.label_url} alt={`${l.carrier} ${l.service} label, ${l.tracking_number}`} className="mx-auto h-auto w-[4in] bg-white" />
        <div className="mt-5 flex flex-col items-center gap-3 print:hidden"><PrintButton /><a href={l.label_url} target="_blank" rel="noopener noreferrer" className="text-[14.5px] font-bold"><span className="meet-line">Open the label file</span></a></div>
      </div>
    </div>
  );
  if (!l.is_test) notFound(); // a drawn stand-in is never handed out as real postage
  const bars: number[] = String(l.tracking_number).split("").map((c: string) => c.charCodeAt(0));
  return (
    <div className="grid min-h-dvh place-items-center bg-surface p-6 print:bg-white print:p-0">
      <div>
        <div className="mx-auto w-[4in] border-2 border-ink bg-white p-4 text-ink print:border-0" style={{ minHeight: "6in" }}>
          <div className="flex items-start justify-between border-b-2 border-ink pb-2"><p className="wide text-[22px] font-bold">{l.carrier}</p><p className="text-right text-[11px] font-semibold uppercase">{l.service}{l.is_test && <><br />Test label: not valid for postage</>}</p></div>
          <div className="border-b border-ink py-3"><p className="text-[10px] font-semibold">FROM</p><A a={from} /></div>
          <div className="border-b-2 border-ink py-5"><p className="text-[10px] font-semibold">SHIP TO</p><div className="text-[17px] font-semibold"><A a={to} /></div></div>
          <div className="py-4 text-center">
            <svg viewBox={`0 0 ${bars.length * 9} 60`} className="mx-auto h-16 w-full" aria-hidden>{bars.map((b, i) => <g key={i}><rect x={i * 9} y="0" width={1 + (b % 3)} height="60" /><rect x={i * 9 + 4} y="0" width={1 + (b % 2)} height="60" /></g>)}</svg>
            <p className="num mt-1 text-[13px] font-semibold tracking-[0.2em]">{l.tracking_number}</p>
          </div>
          <p className="border-t border-ink pt-2 text-[10px]">Ref {sh.transactions.reference}</p>
        </div>
        <div className="mt-5 flex justify-center print:hidden"><PrintButton /></div>
      </div>
    </div>
  );
}
