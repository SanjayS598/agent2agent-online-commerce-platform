"use client";
import Link from "next/link";
import { Spread } from "@/components/spread";
import { Chip } from "@/components/ui";
import { timeAgo } from "@/lib/client/api";

export type NegRow = { id: string; title: string; image: string | null; side: "buyer" | "seller"; status: string; bid: number | null; ask: number | null; deal: number | null; round: number; maxRounds: number; updatedAt: string; paused: boolean; turn: string | null };
const STATUS: Record<string, { label: string; tone: "bid" | "good" | "neutral" | "bad" | "warn" }> = {
  INITIATED: { label: "Opening", tone: "bid" }, ACTIVE: { label: "Negotiating", tone: "bid" }, OFFER_PENDING: { label: "Offer on the table", tone: "bid" },
  CONDITIONALLY_ACCEPTED: { label: "Almost there", tone: "warn" }, ACCEPTED: { label: "Deal", tone: "good" }, REJECTED: { label: "No deal", tone: "neutral" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" }, EXPIRED: { label: "Expired", tone: "neutral" }, CANCELED: { label: "Canceled", tone: "neutral" },
};

export function NegotiationRow({ n }: { n: NegRow }) {
  const s = STATUS[n.status] ?? { label: n.status, tone: "neutral" as const };
  const open = ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"].includes(n.status);
  return (
    <Link href={`/negotiations/${n.id}`} className="group grid grid-cols-[60px_1fr] items-center gap-x-4 gap-y-1 rounded-[14px] px-3 py-4 transition-colors hover:bg-surface sm:grid-cols-[60px_minmax(0,1.2fr)_minmax(0,1fr)]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {n.image ? <img src={n.image} alt="" className="row-span-2 size-[60px] rounded-[14px] object-cover transition-[border-radius] duration-500 group-hover:rounded-[26px_6px_26px_6px] sm:row-span-1" /> : <div className="row-span-2 size-[60px] rounded-[14px] bg-line sm:row-span-1" />}
      <div className="min-w-0">
        <p className="thicken truncate text-[16px] font-bold">{n.title}</p>
        <div className="mt-1 flex items-center gap-2 text-[13px] text-ink-2">
          <Chip tone={n.paused ? "warn" : s.tone} live={open && !n.paused}>{n.paused ? "Paused" : s.label}</Chip>
          <span>{n.side === "buyer" ? "Buying" : "Selling"}</span>
          <span className="num hidden sm:inline">round {n.round}/{n.maxRounds}</span>
          <span className="hidden sm:inline">{timeAgo(n.updatedAt)}</span>
        </div>
      </div>
      <Spread className="col-start-2 sm:col-start-3" compact={false} bid={n.bid} ask={n.ask} deal={n.status === "ACCEPTED" ? n.deal : null} />
    </Link>
  );
}
