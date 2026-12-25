"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { MARKETPLACES, type MarketplaceId } from "@/lib/marketplaces/catalog";
import { Button, Chip } from "@/components/ui";
import { MarketplaceTile } from "./marketplace-tile";

type Conn = { marketplace: MarketplaceId; status: "assisted" | "active" | "expired"; account_name: string | null };

export function ConnectionList({ conns, ebayReady }: { conns: Conn[]; ebayReady: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const by = new Map(conns.map((c) => [c.marketplace, c]));
  const ebay = by.get("ebay"), linked = ebay?.status === "active";
  async function send(key: string, body: object, msg: string) {
    setBusy(key);
    try { await api("/api/connections", { body }); toast.success(msg); router.refresh(); } catch { /* the toast says why */ } finally { setBusy(null); }
  }
  const assisted = MARKETPLACES.filter((m) => m.id !== "ebay" || !ebayReady);
  const toggle = (id: MarketplaceId, name: string) => {
    const on = by.has(id);
    return <Button size="sm" variant={on ? "secondary" : "primary"} aria-label={on ? `Stop using ${name}` : `Use ${name}`} loading={busy === id} onClick={() => send(id, { action: "use", marketplace: id, on: !on }, on ? `${name} removed` : `${name} added to your listings`)}>{on ? "Remove" : "Use"}</Button>;
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      {ebayReady && (
        <section className="lock flex flex-col rounded-[var(--radius-panel)] bg-ink p-6 text-white">
          <div className="flex items-center gap-3"><MarketplaceTile id="ebay" /><h2 className="wide flex-1 text-[22px] font-bold">eBay</h2>{linked && <Chip tone="good">Connected</Chip>}{ebay?.status === "expired" && <Chip tone="warn">Reconnect</Chip>}</div>
          {ebay?.account_name && <p className="mt-3 text-[14px] text-white/80">Signed in as {ebay.account_name}</p>}
          <ul className="mt-5 flex-1 space-y-2.5 text-[15px] font-medium leading-snug">
            <li>Posts your listing with your own words and photos, when you press Post.</li>
            <li>Lets your agent answer buyers&apos; offers inside your minimum. You&apos;re asked first, unless you&apos;ve allowed selling without asking.</li>
            <li>Watches for a sale there and takes the item off Amidly.</li>
            <li>Takes it off eBay when it gets a buyer here.</li>
          </ul>
          <p className="mt-5 text-[13px] leading-relaxed text-white/75">You sign in on eBay&apos;s own site, so we never see your password. eBay gets the listing, its photos and your ZIP code. Its selling fees apply to sales there.</p>
          <div className="mt-5">{linked
            ? <Button className="bg-white text-ink hover:text-white" loading={busy === "ebay"} onClick={() => { if (confirm("Disconnect eBay? Listings already there stay up, and you'll need to take them down yourself.")) void send("ebay", { action: "disconnect_ebay" }, "eBay disconnected"); }}>Disconnect</Button>
            : <a href="/auth/ebay" className="meet inline-flex h-11 items-center rounded-[var(--radius-control)] bg-white px-5 text-[14.5px] font-semibold text-ink transition-colors hover:text-white">{ebay?.status === "expired" ? "Connect again" : "Connect eBay"}</a>}</div>
        </section>)}
      <section className={ebayReady ? "" : "lg:col-span-2"}>
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-paper">
          <div className="border-b border-line bg-surface px-5 py-4"><h2 className="text-[16px] font-bold">Post with our help</h2><p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-ink-2">You press the button on these sites yourself{ebayReady ? ", because they don't let apps post for you" : ""}. Amidly hands you the text and photos, opens their form, then reminds you to take the item down once it sells.</p></div>
          <ul className={ebayReady ? "divide-y divide-line" : "grid gap-px bg-line sm:grid-cols-2"}>
            {assisted.map((m) => <li key={m.id} className="flex items-center gap-3.5 bg-paper px-5 py-3"><MarketplaceTile id={m.id} className={by.has(m.id) ? "ring-[3px] ring-bid" : ""} /><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold leading-tight">{m.name}</span><span className="text-[13px] text-ink-2">{m.goodFor}</span></span>{toggle(m.id, m.name)}</li>)}
          </ul>
        </div>
      </section>
    </div>
  );
}
