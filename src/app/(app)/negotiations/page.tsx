import { requirePageUser } from "@/lib/server/auth";
import { negotiationRows } from "@/lib/server/negotiations";
import { EmptyState, PageHeader, TabLinks, Button } from "@/components/ui";
import { TalkRow, talksFor } from "@/components/app/talk-row";
import { PasteListing } from "@/components/app/paste-listing";
import { NegotiationRow } from "@/components/app/negotiation-row";

export const metadata = { title: "Negotiations" };
const OPEN = ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"];

export default async function Negotiations({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requirePageUser();
  const show = (await searchParams).show ?? "live";
  const [all, talks] = await Promise.all([negotiationRows(user.id, { limit: 100 }), talksFor(user.id, { limit: 60, statuses: show === "live" ? ["your_turn", "sending", "waiting", "agreed"] : show === "deals" ? ["done"] : ["ended"] })]);
  const rows = all.filter((n) => show === "live" ? OPEN.includes(n.status) : show === "deals" ? n.status === "ACCEPTED" : !OPEN.includes(n.status) && n.status !== "ACCEPTED");
  const counts = { live: all.filter((n) => OPEN.includes(n.status)).length, deals: all.filter((n) => n.status === "ACCEPTED").length };
  return (
    <>
      <PageHeader title="Negotiations" description="Your agent and theirs, live. Nobody types these but the agents. Blue is the buyer, red is the seller." actions={<PasteListing>Haggle on another site</PasteListing>} />
      <TabLinks tabs={[{ href: "/negotiations", label: `Live${counts.live ? ` ${counts.live}` : ""}` }, { href: "/negotiations?show=deals", label: `Deals${counts.deals ? ` ${counts.deals}` : ""}` }, { href: "/negotiations?show=closed", label: "No deal" }]}
        active={show === "live" ? "/negotiations" : `/negotiations?show=${show}`} />
      {rows.length ? <div className="snap -mx-3">{rows.map((n) => <NegotiationRow key={n.id} n={n} />)}</div>
        : !talks.length && <EmptyState title={show === "live" ? "Nobody at the table" : "Nothing here yet"} body="Start a buying mission or list something and your agent will begin negotiating as soon as there's a match." action={<Button href="/missions/new">New mission</Button>} />}
      {talks.length > 0 && <section className={rows.length ? "mt-12" : ""}><h2 className="wide text-[20px] font-bold leading-tight">On other marketplaces</h2><p className="mb-2 mt-1 max-w-[66ch] text-[14.5px] text-ink-2">Sellers there don&apos;t have agents. Yours sets the price and writes the messages.</p><div className="snap -mx-3">{talks.map((t) => <TalkRow key={t.id} t={t} />)}</div></section>}
    </>
  );
}
