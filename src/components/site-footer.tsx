import Link from "next/link";
import { POLICIES } from "@/lib/routes";
import { Wordmark } from "./wordmark";

const GROUPS = [
  { title: "Product", links: [{ href: "/#how", label: "How it works" }, { href: "/pricing", label: "Pricing" }, { href: "/developers", label: "Developers" }] },
  { title: "Buying and selling", links: POLICIES.filter((p) => ["/returns", "/prohibited-items", "/contact"].includes(p.href)) },
  { title: "Legal", links: POLICIES.filter((p) => ["/terms", "/privacy", "/cookies"].includes(p.href)) },
];
export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-paper">
      <div className="mx-auto grid w-full max-w-[1240px] gap-10 px-5 py-12 sm:grid-cols-[1.4fr_repeat(3,1fr)] sm:px-8">
        <div><Wordmark small /><p className="mt-3 max-w-[26ch] text-[14px] leading-relaxed text-ink-2">You tell your agent. Your agent deals with theirs. People never have to.</p></div>
        {GROUPS.map((g) => <nav key={g.title} aria-label={g.title}><p className="text-[14px] font-bold">{g.title}</p><ul className="mt-3 space-y-2.5 text-[14px] text-ink-2">{g.links.map((l) => <li key={l.href}><Link href={l.href}><span className="meet-line">{l.label}</span></Link></li>)}</ul></nav>)}
      </div>
      <p className="mx-auto w-full max-w-[1240px] px-5 pb-8 text-[13px] leading-relaxed text-ink-2 sm:px-8">Other marketplaces&apos; names and logos belong to their owners. They don&apos;t sponsor or endorse Amidly.</p>
      <div className="flex h-[5px]" aria-hidden><span className="fill flex-1 bg-bid" /><span className="fill fill-r flex-1 bg-ask" /></div>
    </footer>
  );
}
