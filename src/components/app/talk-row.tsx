import Link from "next/link";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import { siteName, talkLink, type Talk } from "@/lib/domain/outside";
import { Chip } from "@/components/ui";
import type { MarketplaceId } from "@/lib/marketplaces/catalog";
import { ItemImage } from "./item-image";
import { MarketplaceTile } from "./marketplace-tile";

export const TALK_STATUS: Record<string, { label: string; tone: "bid" | "good" | "neutral" | "warn" }> = {
  your_turn: { label: "Ready to send", tone: "warn" }, sending: { label: "Sending", tone: "bid" }, waiting: { label: "Waiting for an answer", tone: "bid" },
  agreed: { label: "Agreed", tone: "good" }, done: { label: "Done", tone: "good" }, ended: { label: "No deal", tone: "neutral" },
};
export async function talksFor(userId: string, f: { open?: boolean; statuses?: Talk["status"][]; missionId?: string; listingId?: string; limit?: number }) {
  let q = db().from("external_talks").select("*").eq("user_id", userId).order("updated_at", { ascending: false }).limit(f.limit ?? 30);
  if (f.missionId) q = q.eq("mission_id", f.missionId);
  if (f.listingId) q = q.eq("listing_id", f.listingId);
  if (f.statuses) q = q.in("status", f.statuses);
  return ((await q).data ?? []) as Talk[];
}
export function TalkRow({ t }: { t: Talk }) {
  const s = TALK_STATUS[t.status];
  const line = t.status === "your_turn" && t.draft?.priceCents ? `${t.draft.action === "accept" ? "Agree to" : "Offer"} ${usd(t.draft.priceCents)}` : t.agreed_cents ? usd(t.agreed_cents) : t.my_last_cents ? `You're at ${usd(t.my_last_cents)}` : `Asking ${usd(t.ask_cents)}`;
  return (
    <Link href={talkLink(t.id)} className="group grid grid-cols-[60px_1fr] items-center gap-x-4 gap-y-1 rounded-[14px] px-3 py-4 transition-colors hover:bg-surface sm:grid-cols-[60px_minmax(0,1fr)_auto]">
      <div className="size-[60px] overflow-hidden rounded-[14px] transition-[border-radius] duration-500 group-hover:rounded-[26px_6px_26px_6px]"><ItemImage src={t.image_url} title={t.title} /></div>
      <div className="min-w-0"><p className="thicken truncate text-[16px] font-bold">{t.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-2"><Chip tone={s.tone} live={t.status === "waiting" && t.automatic}>{s.label}</Chip><span className="flex items-center gap-1.5"><MarketplaceTile id={t.marketplace as MarketplaceId} className="size-5" />{t.side === "buyer" ? "Buying" : "Selling"} on {siteName(t.marketplace)}</span></div></div>
      <span className="num col-start-2 text-[15px] font-bold sm:col-start-3">{line}</span>
    </Link>
  );
}
