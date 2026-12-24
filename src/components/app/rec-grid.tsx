"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { ListingCard } from "./listing-card";
import type { ListingCard as L } from "@/lib/server/queries";

const send = (listingId: string, action: "click" | "dismiss") =>
  fetch("/api/recs/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ listingId, action }), keepalive: true }).catch(() => {});

/** Recommendation grid: each card shows why it was picked, and can be dismissed in one tap. */
export function RecGrid({ items, cols = "grid-cols-2 md:grid-cols-3 lg:grid-cols-4" }: { items: { listing: L; reason: string }[]; cols?: string }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const visible = items.filter((i) => !hidden.has(i.listing.id));
  if (!visible.length) return <p className="text-[15px] text-ink-2">That's everything for now. Your agent will find more as new listings arrive.</p>;
  return (
    <div className={`grid gap-x-4 gap-y-8 ${cols}`}>
      <AnimatePresence initial={false}>
        {visible.map(({ listing, reason }) => (
          <motion.div key={listing.id} layout exit={{ opacity: 0, x: 90, rotate: 9, transition: { duration: 0.3 } }} className="group/rec relative" onClickCapture={(e) => { if (!(e.target as HTMLElement).closest("button")) void send(listing.id, "click"); }}>
            <ListingCard l={listing} note={reason} />
            <button type="button" aria-label={`Not interested in ${listing.title}`} title="Not interested"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setHidden((h) => new Set(h).add(listing.id)); void send(listing.id, "dismiss"); toast("Got it. You'll see less like this."); }}
              className="absolute right-2 top-2 z-10 grid size-8 place-items-center rounded-full bg-paper/90 text-ink opacity-100 shadow-[0_1px_3px_rgba(0,0,0,.12)] backdrop-blur transition hover:text-ink sm:opacity-0 sm:group-hover/rec:opacity-100 focus-visible:opacity-100">
              <X className="size-4 transition-transform duration-300 hover:rotate-90" strokeWidth={3} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
