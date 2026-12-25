import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { usd } from "@/lib/money";
import type { MarketplaceId } from "@/lib/marketplaces/catalog";
import { MarketplaceTile } from "@/components/app/marketplace-tile";
import { siteName, talkMessages, type Talk } from "@/lib/domain/outside";
import { BINDING } from "@/lib/marketplaces/talk";
import { Spread } from "@/components/spread";
import { AgentMark, Chip } from "@/components/ui";
import { Swell } from "@/components/swell";
import { ItemImage } from "@/components/app/item-image";
import { TalkTurn } from "@/components/app/talk-turn";
import { TALK_STATUS } from "@/components/app/talk-row";

export const metadata = { title: "Negotiation" };

export default async function OutsideTalk({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser(), { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data } = await db().from("external_talks").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!data) notFound();
  const t = data as Talk, site = siteName(t.marketplace), s = TALK_STATUS[t.status], buying = t.side === "buyer", messages = await talkMessages(t.id);
  const { data: agent } = await db().from("agents").select("handle").eq("user_id", user.id).single();
  const mine = t.status === "your_turn" ? t.draft?.priceCents ?? t.my_last_cents : t.my_last_cents, theirs = t.their_last_cents ?? (buying ? t.ask_cents : null);
  return (
    <div>
      <Link href="/negotiations" className="mb-6 inline-block text-[15px] font-bold"><span className="meet-line">Negotiations</span></Link>
      <div className="flex flex-wrap items-center gap-5">
        <div className="seam size-24 overflow-hidden rounded-[14px] sm:size-32"><ItemImage src={t.image_url} title={t.title} /></div>
        <div className="min-w-0 flex-1 basis-[200px]">
          <p className="text-[15px] font-semibold text-ink-2"><span className="inline-flex items-center gap-2"><MarketplaceTile id={t.marketplace as MarketplaceId} className="size-6" />{buying ? "Buying" : "Selling"} on {site}</span></p>
          <h1 className="display mt-1 text-[26px] sm:text-[34px]"><Swell text={t.title} /></h1>
          <div className="mt-3 flex flex-wrap items-center gap-2"><Chip tone={s.tone}>{s.label}</Chip><span className="num text-[13px] text-muted">Asking {usd(t.ask_cents)}{t.shipping_cents ? `, ${usd(t.shipping_cents)} shipping` : ""}</span></div>
        </div>
      </div>
      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          <TalkTurn key={`${t.status}:${t.round}:${t.updated_at}`} t={{ id: t.id, side: t.side, site, url: t.url, status: t.status, automatic: t.automatic, binding: BINDING.has(t.marketplace), draft: t.draft, askCents: t.ask_cents, shippingCents: t.shipping_cents, limitCents: t.limit_cents, theirLastCents: t.their_last_cents, agreedCents: t.agreed_cents, myLastCents: t.my_last_cents, error: t.last_error }} />
          {messages.length > 0 && (
            <section><h2 className="wide mb-4 text-[20px] font-bold leading-tight">So far</h2>
              <ol className="space-y-3">{messages.map((m) => { const us = m.sender === "agent"; return (
                <li key={m.id} className={`flex items-end gap-2.5 ${us ? "flex-row-reverse" : ""}`}>
                  {us && <AgentMark handle={agent?.handle ?? "agent"} size={32} />}
                  <div className={`max-w-[80%] rounded-[14px] px-5 py-3.5 ${us ? "rounded-br-[5px] bg-ink text-white" : "rounded-bl-[5px] bg-surface"}`}>
                    <p className={`mb-1 text-[12.5px] font-semibold ${us ? "text-white/75" : "text-ink-2"}`}>{us ? "Your agent" : `The ${buying ? "seller" : "buyer"} on ${site}`}</p>
                    <p className="whitespace-pre-wrap break-words text-[15px] font-medium leading-relaxed">{m.body}</p>
                  </div>
                </li>); })}</ol></section>)}
        </div>
        <aside className="space-y-8">
          <section className="rounded-[20px] bg-surface p-6">
            <Spread bid={buying ? mine : theirs} ask={buying ? theirs : mine ?? t.ask_cents} deal={t.agreed_cents} />
            <p className="num mt-5 text-[14px] text-ink-2">{buying ? `Your limit is ${usd(t.limit_cents)} before shipping.` : `The least your agent takes here is ${usd(t.limit_cents)}, which covers your minimum and an estimate of what ${site} keeps.`} Only you and your agent can see that.</p>
          </section>
          <section><h2 className="wide mb-2 text-[18px] font-bold leading-tight">Why you press send</h2>
            <p className="text-[14.5px] leading-relaxed text-ink-2">{t.automatic ? "eBay lets your agent answer offers on your listings. If you've allowed selling without asking, your agent answers alone. If not, you're asked first." : `On Amidly the other side has an agent too, and the two agents settle the price alone. On ${site} the other side is a person, and ${site} ${BINDING.has(t.marketplace) ? "treats an offer as a promise to buy" : "has no way for an app to message people for you"}. So your agent decides every price and writes every message, and you pass them on. ${BINDING.has(t.marketplace) ? "If a seller accepts one, you're expected to buy." : "At the end you get the result, and nothing is agreed until you say so."}`}</p></section>
        </aside>
      </div>
    </div>
  );
}
