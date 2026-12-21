import Link from "next/link";
import { usd } from "@/lib/money";
import type { ListingCard as L } from "@/lib/server/queries";
import { ItemImage } from "./item-image";

const COND: Record<string, string> = { new: "New", like_new: "Like new", good: "Good", fair: "Fair", poor: "Poor" };

export function ListingCard({ l, note }: { l: L; note?: string }) {
  return (
    <Link href={`/marketplace/${l.id}`} className="group block">
      <div className="relative aspect-[4/3.4] overflow-hidden rounded-[14px] bg-surface">
        <ItemImage src={l.image} title={l.title} imgClassName="transition-transform duration-500 ease-[var(--ease-out-quint)] group-hover:scale-[1.035]" />
        {l.status !== "active" && <span className="absolute left-2.5 top-2.5 rounded-full bg-ink px-2 py-0.5 text-[11.5px] font-medium text-white">{l.status === "reserved" ? "In a deal" : l.status}</span>}
        {l.is_seeded && <span className="absolute bottom-2.5 right-2.5 rounded-full bg-paper/90 px-1.5 py-px text-[10.5px] font-medium text-muted backdrop-blur">demo</span>}
      </div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <p className="line-clamp-2 text-[14px] font-medium leading-snug">{l.title}</p>
        <p className="num shrink-0 text-[14.5px] font-semibold">{usd(l.price_cents)}</p>
      </div>
      <p className="mt-1 text-[12.5px] text-muted">
        {COND[l.condition] ?? l.condition}{l.city ? `, ${l.city}` : ""}{l.miles != null ? ` (${Math.round(l.miles)} mi)` : ""}
      </p>
      {note && <p className="mt-1 text-[12.5px] font-medium text-bid">{note}</p>}
    </Link>
  );
}
