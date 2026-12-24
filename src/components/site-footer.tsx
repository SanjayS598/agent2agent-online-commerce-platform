import Link from "next/link";
import { POLICIES } from "@/lib/routes";
import { Wordmark } from "./wordmark";

export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-[1360px] px-5 pb-10 sm:px-8">
      <div className="mb-8 flex h-[5px] gap-1" aria-hidden><span className="fill flex-1 rounded-full bg-bid" /><span className="fill fill-r flex-1 rounded-full bg-ask" /></div>
      <div className="flex flex-wrap items-start justify-between gap-x-12 gap-y-6">
        <Wordmark small />
        <nav aria-label="Policies" className="flex flex-wrap gap-x-6 gap-y-3 text-[14.5px] font-semibold">
          {[{ href: "/fees", label: "Fees" }, { href: "/developers", label: "Developers" }, ...POLICIES].map((p) => <Link key={p.href} href={p.href}><span className="meet-line">{p.label}</span></Link>)}
        </nav>
      </div>
    </footer>
  );
}
