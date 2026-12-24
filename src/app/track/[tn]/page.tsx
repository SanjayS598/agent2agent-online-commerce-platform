import { notFound } from "next/navigation";
import { db } from "@/lib/supabase/admin";
import { Wordmark } from "@/components/wordmark";
import { LocalTime } from "@/components/local-time";
import { Swell } from "@/components/swell";
import { cn } from "@/lib/cn";

export const metadata = { title: "Tracking", robots: { index: false } };

/** Public tracking by number: carrier status only, never names, addresses or prices. */
export default async function Track({ params }: { params: Promise<{ tn: string }> }) {
  const { tn } = await params;
  if (!/^[A-Z0-9]{8,40}$/i.test(tn)) notFound();
  const { data: s } = await db().from("shipments").select("carrier, service, status, eta, events").eq("tracking_number", tn).maybeSingle();
  if (!s) notFound();
  const events = ((s.events ?? []) as { at: string; status: string; detail?: string }[]).slice().reverse();
  return (
    <div className="mx-auto min-h-dvh max-w-[560px] px-5 py-8">
      <Wordmark />
      <p className="num mt-14 text-[13px] text-muted">{s.carrier} {s.service}, {tn}</p>
      <h1 className="display mt-2 text-[52px] sm:text-[84px]"><Swell text={s.status.replace(/_/g, " ").replace(/^./, (c: string) => c.toUpperCase())} /></h1>
      {s.eta && s.status !== "delivered" && <p className="mt-2 text-[16px] text-ink-2">Expected {new Date(s.eta).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>}
      <ol className="snap mt-10 space-y-6 border-l-[3px] border-line pl-6">
        {events.map((e, i) => (
          <li key={i} className="relative">
            <span className={cn("absolute -left-[32px] top-1 size-[13px] rounded-full ring-4 ring-paper", i === 0 ? "bg-ink" : "bg-line-2")} />
            <p className="text-[17px] font-bold capitalize">{e.status.replace(/_/g, " ")}</p>
            {e.detail && <p className="text-[13.5px] text-muted">{e.detail}</p>}
            <p className="num text-[13px] text-ink-2"><LocalTime at={e.at} /></p>
          </li>
        ))}
      </ol>
      <p className="mt-12 text-[12.5px] text-muted">Sandbox shipment. Tracking is simulated.</p>
    </div>
  );
}
