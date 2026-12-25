"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { MARKETPLACE } from "@/lib/marketplaces/catalog";
import { CONNECT_LATER } from "@/lib/marketplaces/connect";
import { Button, Dialog } from "@/components/ui";
import { MarketplaceTile } from "./marketplace-tile";

type Site = "ebay" | "facebook";
const SIGN_IN: Record<Site, string> = { ebay: "https://www.ebay.com/signin/", facebook: "https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Fmarketplace%2F" };
const RESULT: Record<string, [boolean, string]> = { connected: [true, "eBay is connected"], declined: [false, "eBay wasn't connected. Nothing changed."], failed: [false, "eBay didn't finish connecting. Try again."], off: [false, "Connecting eBay isn't switched on yet."] };

/** While Amidly has little for sale, offers the two biggest places to look. Opens by itself until they say "Not now". */
export function ConnectPrompt({ done, ebayReady, auto, result }: { done: Site[]; /** eBay has a real connection here. Without it, and always on Facebook, people sign in on the site itself. */ ebayReady: boolean; auto: boolean; result?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [added, setAdded] = useState<Site[]>([]);
  useEffect(() => { if (!auto) return; const t = setTimeout(() => setOpen(true), 700); return () => clearTimeout(t); }, [auto]);
  useEffect(() => { const r = result ? RESULT[result] : undefined; if (r) (r[0] ? toast.success : toast.error)(r[1], { id: "ebay" }); }, [result]);
  const has = (s: Site) => done.includes(s) || added.includes(s), left = (["ebay", "facebook"] as const).filter((s) => !has(s));
  function change(o: boolean) {
    setOpen(o);
    if (o) return;
    document.cookie = `${CONNECT_LATER}=1; path=/; max-age=${7 * 86400}; samesite=lax`;
    if (added.length) router.refresh();
  }
  function use(s: Site) {
    setAdded((a) => [...a, s]);
    api("/api/connections", { body: { action: "use", marketplace: s, on: true } }).catch(() => setAdded((a) => a.filter((x) => x !== s)));
  }
  const row = (s: Site, body: string) => {
    const linked = s === "ebay" && ebayReady, button = "meet inline-flex h-11 shrink-0 items-center justify-center rounded-[12px] bg-ink px-4 text-[14.5px] font-bold text-white";
    return (
      <li className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] bg-surface p-4">
        <MarketplaceTile id={s} />
        <div className="min-w-0 flex-1 basis-[190px]"><p className="text-[16px] font-bold leading-tight">{MARKETPLACE[s].name}</p><p className="mt-1 text-[14px] leading-snug text-ink-2">{added.includes(s) ? "Finish signing in in the tab that opened." : body}</p></div>
        {has(s) ? <span className="inline-flex h-11 items-center gap-1.5 text-[14.5px] font-bold text-good"><Check className="size-4" strokeWidth={3} />{linked ? "Connected" : "Added"}</span>
          : linked ? <a href="/auth/ebay?from=marketplace" className={button}>Connect eBay</a>
          : <a href={SIGN_IN[s]} target="_blank" rel="noopener noreferrer" onClick={() => use(s)} className={button}>Sign in to {s === "ebay" ? "eBay" : "Facebook"}</a>}
      </li>
    );
  };
  return (
    <>
      <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] bg-surface px-4 py-3.5">
        <span className="flex -space-x-2.5">{left.map((s) => <MarketplaceTile key={s} id={s} className="size-9" />)}</span>
        <p className="min-w-0 flex-1 basis-[220px] text-[15px] font-semibold">{left.length ? `Amidly is just getting started. Add ${left.map((s) => MARKETPLACE[s].name).join(" and ")} to find more.` : "You're set up to look further."}</p>
        {left.length > 0 && <Button size="sm" onClick={() => setOpen(true)}>Set up</Button>}
      </div>
      <Dialog open={open} onOpenChange={change} wide title="Look in more places" description="Not much is for sale on Amidly yet. Add the places you already use, so you can search them from here and sell there too.">
        <ul className="snap space-y-2.5">
          {row("ebay", ebayReady ? "Lets your agent post your listings there and answer offers. You approve this on eBay's own site." : "Anyone can search eBay. You need to be signed in to buy or message a seller.")}
          {row("facebook", "Facebook limits what you see until you sign in. Sign in once in this browser, and searches you open from here work.")}
        </ul>
        <p className="mt-4 text-[13.5px] leading-relaxed text-ink-2">You sign in on their sites, so we never see your passwords. Facebook doesn&apos;t let apps connect to Marketplace, so your agent can&apos;t search or message there without you.</p>
        <div className="mt-5 flex justify-end"><Button variant={left.length ? "secondary" : "primary"} onClick={() => change(false)}>{left.length ? "Not now" : "Done"}</Button></div>
      </Dialog>
    </>
  );
}
