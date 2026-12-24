import { cn } from "@/lib/cn";
import { MARKETPLACE, type MarketplaceId } from "@/lib/marketplaces/catalog";

/** Initials in our own colours. We don't use other companies' logos. */
export function MarketplaceTile({ id, className }: { id: MarketplaceId; className?: string }) {
  const n = MARKETPLACE[id].name;
  return <span aria-hidden className={cn("wide grid size-11 shrink-0 place-items-center rounded-[12px] border-2 border-ink bg-paper text-[15px] font-bold", className)}>{id === "ebay" ? "eB" : n.slice(0, 2)}</span>;
}
