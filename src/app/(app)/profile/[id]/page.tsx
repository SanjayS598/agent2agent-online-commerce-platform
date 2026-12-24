import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BadgeCheck, CalendarDays, MapPin, Package, ShoppingBag, Star } from "lucide-react";
import { requirePageUser } from "@/lib/server/auth";
import { db } from "@/lib/supabase/admin";
import { listingCardsByIds } from "@/lib/server/queries";
import { reputationFor } from "@/lib/domain/trust";
import { Swell } from "@/components/swell";
import { ListingCard } from "@/components/app/listing-card";
import { AgentMark, EmptyState, TabLinks, UserAvatar } from "@/components/ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Public fields only: never email, street address, ZIP, coordinates or limits. */
const loadProfile = cache(async (key: string) => {
  const q = db().from("profiles").select("id, display_name, handle, bio, city, region, avatar_path, created_at, suspended_at, deleted_at, verification_status");
  const { data } = await (UUID.test(key) ? q.eq("id", key) : q.eq("handle", key.toLowerCase())).maybeSingle();
  return data && !data.deleted_at && !data.suspended_at ? data : null;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProfile((await params).id);
  return { title: p?.display_name || "Profile" };
}

const monthYear = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export default async function Profile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const me = await requirePageUser();
  const key = (await params).id;
  const p = await loadProfile(key);
  if (!p) notFound();
  const tab = (await searchParams).tab === "sold" ? "sold" : (await searchParams).tab === "reviews" ? "reviews" : "listings";
  const own = p.id === me.id;
  const base = `/profile/${p.handle ?? p.id}`;

  const [{ data: agent }, { data: active }, { data: sold }, { count: bought }, { data: reviews }, rep] = await Promise.all([
    db().from("agents").select("handle, name, reputation_score, completed_transactions").eq("user_id", p.id).eq("kind", "platform").maybeSingle(),
    db().from("listings").select("id").eq("seller_user_id", p.id).in("status", ["active", "reserved"]).order("published_at", { ascending: false }).limit(48),
    db().from("listings").select("id").eq("seller_user_id", p.id).eq("status", "sold").order("updated_at", { ascending: false }).limit(48),
    db().from("transactions").select("id", { count: "exact", head: true }).eq("buyer_user_id", p.id).in("status", ["DELIVERED", "COMPLETED"]),
    db().from("reviews").select("id, rating, comment, role, created_at, reviewer:reviewer_user_id(id, display_name, handle, avatar_path)").eq("reviewee_user_id", p.id).order("created_at", { ascending: false }).limit(50),
    reputationFor(p.id),
  ]);
  const pct = (v: number | null) => (v === null ? "Not enough yet" : `${Math.round(v * 100)}%`);
  const rs = reviews ?? [];
  const avg = rs.length ? rs.reduce((s, r) => s + r.rating, 0) / rs.length : null;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, c: rs.filter((r) => r.rating === n).length }));
  const cards = tab === "reviews" ? [] : await listingCardsByIds(((tab === "sold" ? sold : active) ?? []).map((l) => l.id));
  const order = new Map(((tab === "sold" ? sold : active) ?? []).map((l, i) => [l.id, i]));
  cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const firstName = p.display_name.split(" ")[0] || "them";
  const avatar = p.avatar_path ? `/api/media/${p.avatar_path}` : null;

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <UserAvatar name={p.display_name} src={avatar} size={128} className="ring-4 ring-paper" />
        <div className="min-w-0 flex-1">
          <h1 className="display text-[44px] sm:text-[72px]"><Swell text={p.display_name || "Amidly member"} /></h1>
          {p.handle && <p className="num mt-1 text-[14px] text-muted">@{p.handle}</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[14px] text-ink-2">
            {avg != null && <span className="flex items-center gap-1.5"><Star className="size-4 fill-ink" /><span className="num font-semibold">{avg.toFixed(1)}</span><span className="text-muted">({rs.length} rating{rs.length === 1 ? "" : "s"})</span></span>}
            {(p.city || p.region) && <span className="flex items-center gap-1.5"><MapPin className="size-4 text-muted" />{[p.city, p.region].filter(Boolean).join(", ")}</span>}
            {p.verification_status === "verified" && <span className="flex items-center gap-1.5 font-bold"><BadgeCheck className="size-5 fill-bid text-white" />Verified</span>}
            <span className="flex items-center gap-1.5"><CalendarDays className="size-4 text-muted" />Joined {monthYear(p.created_at)}</span>
          </div>
          {p.bio && <p className="mt-4 max-w-[62ch] whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2">{p.bio}</p>}
        </div>
        {own && <Link href="/settings?tab=profile" className="inline-flex h-11 shrink-0 items-center rounded-[10px] border-2 border-line-2 px-5 text-[14.5px] font-bold hover:border-ink">Edit profile</Link>}
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <Stat icon={<Package className="size-4" />} value={sold?.length ?? 0} label="Sold" />
        <Stat icon={<ShoppingBag className="size-4" />} value={bought ?? 0} label="Bought" />
        {agent ? (
          <div className="flex items-center gap-3 rounded-[22px] bg-surface p-5">
            <AgentMark handle={agent.handle} size={40} />
            <div className="min-w-0"><p className="truncate text-[14.5px] font-semibold">{agent.name}</p><p className="text-[12.5px] text-muted">Negotiates for {own ? "you" : firstName}, rated <span className="num">{Number(agent.reputation_score).toFixed(1)}</span></p></div>
          </div>
        ) : <div />}
      </section>

      {rep.completed > 0 && <dl className="num flex flex-wrap gap-x-10 gap-y-4">
        {([["Follows through on deals", pct(rep.negotiationReliability)], ["Ships or hands over on time", pct(rep.fulfillmentReliability)], ["Deals disputed", pct(rep.disputeRate)]] as const).map(([k, v]) => <div key={k}><dt className="text-[14px] text-ink-2">{k}</dt><dd className="wide text-[20px] font-bold">{v}</dd></div>)}
      </dl>}

      <div>
        <TabLinks active={tab === "listings" ? base : `${base}?tab=${tab}`} tabs={[
          { href: base, label: "Listings", count: active?.length ?? 0 },
          { href: `${base}?tab=sold`, label: "Sold", count: sold?.length ?? 0 },
          { href: `${base}?tab=reviews`, label: "Ratings", count: rs.length },
        ]} />
        {tab !== "reviews" ? (
          cards.length ? <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">{cards.map((l) => <ListingCard key={l.id} l={l} />)}</div>
            : <EmptyState title={tab === "sold" ? "Nothing sold yet" : "No listings right now"} body={own ? (tab === "sold" ? "Things you sell show up here." : "List something and it shows up here.") : `${firstName} has nothing ${tab === "sold" ? "sold" : "for sale"} at the moment.`} action={own && tab === "listings" ? <Link href="/listings/new" className="text-[15px] font-bold"><span className="meet-line">Sell something</span></Link> : undefined} />
        ) : rs.length ? (
          <div className="grid gap-10 lg:grid-cols-[260px_minmax(0,1fr)]">
            <div>
              <p className="display text-[48px] leading-none">{avg!.toFixed(1)}</p>
              <p className="mt-1 text-[13.5px] text-muted">{rs.length} rating{rs.length === 1 ? "" : "s"}</p>
              <div className="mt-4 space-y-1.5">{dist.map(({ n, c }) => (
                <div key={n} className="flex items-center gap-2 text-[12.5px]"><span className="num w-3 text-muted">{n}</span><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-ink" style={{ width: `${(c / rs.length) * 100}%` }} /></div><span className="num w-5 text-right text-muted">{c}</span></div>
              ))}</div>
            </div>
            <ul className="snap">{rs.map((r) => {
              const who = r.reviewer as unknown as { id: string; display_name: string; handle: string | null; avatar_path: string | null } | null;
              return (
                <li key={r.id} className="flex gap-3 py-4 first:pt-0">
                  <UserAvatar name={who?.display_name ?? "?"} src={who?.avatar_path ? `/api/media/${who.avatar_path}` : null} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      {who ? <Link href={`/profile/${who.handle ?? who.id}`} className="text-[14px] font-semibold hover:underline">{who.display_name}</Link> : <span className="text-[14px] font-semibold">Former member</span>}
                      <span className="text-[12.5px] text-muted">{r.role === "buyer" ? `bought from ${firstName}` : `sold to ${firstName}`}, {new Date(r.created_at).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</span>
                    </div>
                    <p className="mt-0.5 flex gap-0.5" aria-label={`${r.rating} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={i <= r.rating ? "size-4 fill-ink text-ink" : "size-4 text-line-2"} />)}</p>
                    {r.comment && <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">{r.comment}</p>}
                  </div>
                </li>
              );
            })}</ul>
          </div>
        ) : <EmptyState title="No ratings yet" body={own ? "After a deal, the other person can rate you here." : `${firstName} hasn't been rated yet.`} />}
      </div>
    </div>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-[22px] bg-surface p-5">
      <span className="grid size-11 place-items-center rounded-full bg-paper">{icon}</span>
      <div><p className="display num text-[34px]">{value}</p><p className="mt-1 text-[12.5px] text-muted">{label}</p></div>
    </div>
  );
}
