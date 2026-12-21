import Link from "next/link";
import { cn } from "@/lib/cn";

type Ev = { id: string; type: string; title: string; detail: string | null; tone: string; refs: Record<string, string>; created_at: string };
const DOT: Record<string, string> = { positive: "bg-good", attention: "bg-warn", negative: "bg-bad", neutral: "bg-line-2" };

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
    <ol className="relative">
      <span className="absolute bottom-3 left-[3.5px] top-3 w-px bg-line" aria-hidden />
      {events.map((e) => {
        const h = href(e.refs ?? {});
        const body = (
          <>
            <span className={cn("relative z-10 mt-[7px] size-2 shrink-0 rounded-full ring-4 ring-paper", DOT[e.tone] ?? DOT.neutral)} />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] leading-snug">{e.title}</span>
              {e.detail && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{e.detail}</span>}
            </span>
            <time className="num shrink-0 pt-0.5 text-[12px] text-faint" dateTime={e.created_at}>{ago(e.created_at)}</time>
          </>
        );
        return <li key={e.id}>{h ? <Link href={h} className="-mx-2 flex gap-3.5 rounded-[10px] px-2 py-2.5 hover:bg-surface">{body}</Link> : <div className="flex gap-3.5 py-2.5">{body}</div>}</li>;
      })}
    </ol>
  );
}
