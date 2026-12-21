import { requirePageUser } from "@/lib/server/auth";
import { negotiationRows } from "@/lib/server/negotiations";
import { EmptyState, PageHeader, TabLinks, Button } from "@/components/ui";
import { NegotiationRow } from "@/components/app/negotiation-row";

export const metadata = { title: "Negotiations" };
const OPEN = ["INITIATED", "ACTIVE", "OFFER_PENDING", "CONDITIONALLY_ACCEPTED"];

export default async function Negotiations({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requirePageUser();
  const show = (await searchParams).show ?? "live";
  const all = await negotiationRows(user.id, { limit: 100 });
  const rows = all.filter((n) => show === "live" ? OPEN.includes(n.status) : show === "deals" ? n.status === "ACCEPTED" : !OPEN.includes(n.status) && n.status !== "ACCEPTED");
  const counts = { live: all.filter((n) => OPEN.includes(n.status)).length, deals: all.filter((n) => n.status === "ACCEPTED").length };
  return (
    <>
      <PageHeader title="Negotiations" description="Every conversation your agent is having, live. Blue is the buyer, pink is the seller." />
      <TabLinks tabs={[{ href: "/negotiations", label: `Live${counts.live ? ` ${counts.live}` : ""}` }, { href: "/negotiations?show=deals", label: `Deals${counts.deals ? ` ${counts.deals}` : ""}` }, { href: "/negotiations?show=closed", label: "No deal" }]}
        active={show === "live" ? "/negotiations" : `/negotiations?show=${show}`} />
      {rows.length ? <div className="-mx-3 divide-y divide-line">{rows.map((n) => <NegotiationRow key={n.id} n={n} />)}</div>
        : <EmptyState title={show === "live" ? "No live negotiations" : "Nothing here yet"} body="Start a buying mission or list something and your agent will begin negotiating as soon as there's a match." action={<Button href="/missions/new">New mission</Button>} />}
    </>
  );
}
