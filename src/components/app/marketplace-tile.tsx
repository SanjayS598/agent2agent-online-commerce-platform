import { cn } from "@/lib/cn";
import type { MarketplaceId } from "@/lib/marketplaces/catalog";

/** Each company's own app icon, unaltered. They only say which site we mean; the names next to them do the talking. */
export function MarketplaceTile({ id, className }: { id: MarketplaceId | "reverb"; className?: string }) {
  return (
    <span aria-hidden className={cn("relative block size-11 shrink-0 overflow-hidden rounded-[24%] bg-paper ring-1 ring-black/10", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/marketplaces/${id}.png`} alt="" width={128} height={128} loading="lazy" decoding="async" className="size-full object-cover" />
    </span>
  );
}
