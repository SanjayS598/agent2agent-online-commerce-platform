import Link from "next/link";
import { usd } from "@/lib/money";
import type { ListingCard as L } from "@/lib/server/queries";
import { ItemImage } from "./item-image";

const COND: Record<string, string> = { new: "New", like_new: "Like new", good: "Good", fair: "Fair", poor: "Poor" };

export function ListingCard({ l, note, from }: { l: L; note?: string; /** Kept on the link when they searched around another place. */ from?: string }) {
  return (
    <Link href={`/marketplace/${l.id}${from ? `?${from}` : ""}`} className="group block">
      <div className="seam seam-scroll relative aspect-[4/3.6] overflow-hidden rounded-[14px] bg-surface transition-[border-radius] duration-500 ease-[var(--ease-out-quint)] group-hover:rounded-[44px_8px_44px_8px]">
        <ItemImage src={l.image} title={l.title} imgClassName="transition-transform duration-700 ease-[var(--ease-out-quint)] group-hover:scale-[1.09] group-hover:-rotate-1" />
        {l.status !== "active" && <span className="absolute left-2.5 top-2.5 rounded-full bg-ink px-2.5 py-1 text-[12px] font-bold text-white">{l.status === "reserved" ? "In a deal" : l.status}</span>}
        {l.is_seeded && <span className="absolute bottom-2.5 right-2.5 rounded-full bg-paper/90 px-1.5 py-px text-[10.5px] font-medium text-muted backdrop-blur">demo</span>}
      </div>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-3">
        <p className="thicken line-clamp-2 min-w-0 flex-1 basis-[110px] text-[15px] font-semibold leading-snug">{l.title}</p>
        <p className="num wide shrink-0 text-[17px] font-bold leading-tight">{usd(l.price_cents)}</p>
      </div>
      <p className="mt-1 text-[13px] text-ink-2">
        {COND[l.condition] ?? l.condition}{l.city ? `, ${l.city}` : ""}{l.miles != null ? ` (${Math.round(l.miles)} mi)` : ""}
      </p>
      {note && <p className="mt-1 text-[13px] font-semibold text-bid">{note}</p>}
    </Link>
  );
}
