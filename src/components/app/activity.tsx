import Link from "next/link";
import { cn } from "@/lib/cn";

type Ev = { id: string; type: string; title: string; detail: string | null; tone: string; refs: Record<string, string>; created_at: string };
const DOT: Record<string, string> = { positive: "bg-good", attention: "bg-warn", negative: "bg-bad", neutral: "bg-ink" };

function href(r: Record<string, string>) {
  if (r.transaction_id) return `/transactions/${r.transaction_id}`;
  if (r.negotiation_id) return `/negotiations/${r.negotiation_id}`;
  if (r.listing_id) return `/marketplace/${r.listing_id}`;
  if (r.mission_id) return `/missions/${r.mission_id}`;
  return null;
}
const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

export function ActivityFeed({ events }: { events: Ev[] }) {
  if (!events.length) return <p className="py-6 text-[14px] text-muted">Your agent&apos;s work shows up here as it happens.</p>;
  return (
    <ol className="snap relative">
      {events.map((e) => {
        const h = href(e.refs ?? {});
        const body = (
          <>
            <span className={cn("mt-[5px] h-3.5 w-1.5 shrink-0 rounded-[3px] transition-transform duration-300 group-hover:scale-y-150", DOT[e.tone] ?? DOT.neutral)} />
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-semibold leading-snug">{e.title}</span>
              {e.detail && <span className="mt-0.5 block text-[13.5px] leading-snug text-ink-2">{e.detail}</span>}
            </span>
            <time className="num shrink-0 pt-0.5 text-[12px] text-faint" dateTime={e.created_at}>{ago(e.created_at)}</time>
          </>
        );
        return <li key={e.id}>{h ? <Link href={h} className="group -mx-2 flex gap-3.5 rounded-[12px] px-2 py-2.5 hover:bg-surface">{body}</Link> : <div className="flex gap-3.5 py-2.5">{body}</div>}</li>;
      })}
    </ol>
  );
}
