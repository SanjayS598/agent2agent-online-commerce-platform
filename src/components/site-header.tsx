import Link from "next/link";
import { getSessionUser } from "@/lib/server/auth";
import { Wordmark } from "./wordmark";

const LINKS = [{ href: "/#how", label: "How it works" }, { href: "/pricing", label: "Pricing" }, { href: "/developers", label: "Developers" }];
export async function startLink() { return (await getSessionUser()) ? { href: "/home", label: "Open your agent", signedIn: true } : { href: "/signup", label: "Get your agent", signedIn: false }; }

/** The bar across the top of every public page. */
export async function SiteHeader() {
  const go = await startLink();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-8 px-5 sm:px-8">
        <Wordmark />
        <nav aria-label="Main" className="hidden flex-1 items-center gap-7 text-[14.5px] font-semibold md:flex">{LINKS.map((l) => <Link key={l.href} href={l.href}><span className="meet-line">{l.label}</span></Link>)}</nav>
        <div className="ml-auto flex items-center gap-4 text-[14.5px] font-semibold sm:gap-5">
          <Link href="/pricing" className="md:hidden"><span className="meet-line">Pricing</span></Link>
          {!go.signedIn && <Link href="/login"><span className="meet-line">Sign in</span></Link>}
          <Link href={go.href} className="meet hidden h-10 items-center rounded-[10px] bg-ink px-4 text-white sm:inline-flex">{go.label}</Link>
        </div>
      </div>
    </header>
  );
}
