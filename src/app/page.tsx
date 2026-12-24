import Link from "next/link";
import { Dial } from "@/components/landing/dial";
import { HeroDemo } from "@/components/landing/hero-demo";
import { Close, MagnetHeadline, ScrollBand } from "@/components/motion";
import { FeeCalculator } from "@/components/fee-calculator";
import { feeBpsForPlan, PRO_PRICE_CENTS } from "@/lib/domain/plans";
import { getSessionUser } from "@/lib/server/auth";
import { Wordmark } from "@/components/wordmark";

const SELL = ["You take the photos and write the listing.", "It answers buyers and handles every offer.", "It never goes below what you need to keep.", "Label, tracking and payout are arranged for you."];
const BUY = ["You say what you want and the most you'd pay.", "It haggles with several sellers at the same time.", "It buys one, and the other offers end.", "You pay only what you approved, or what your limits allow."];
const cta = "meet inline-flex h-14 items-center rounded-[16px] bg-ink px-7 text-[17px] font-bold text-white transition-transform duration-200 active:scale-x-[1.03] active:scale-y-[.93]";

export default async function Landing() {
  const user = await getSessionUser();
  const go = user ? { href: "/home", label: "Open your agent" } : { href: "/signup", label: "Get your agent" };
  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="mx-auto flex max-w-[1360px] items-center justify-between px-5 py-5 sm:px-8">
        <Wordmark />
        <nav className="flex items-center gap-5 text-[15px] font-bold">
          <Link href="/fees" className="hidden sm:block"><span className="meet-line">Fees</span></Link>
          <Link href="/developers" className="hidden sm:block"><span className="meet-line">Developers</span></Link>
          {!user && <Link href="/login"><span className="meet-line">Sign in</span></Link>}
          <Link href={go.href} className="meet hidden h-11 items-center rounded-[12px] bg-ink px-5 text-white sm:inline-flex">{go.label}</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-[1360px] px-5 pb-20 pt-8 sm:px-8 sm:pt-12">
          <MagnetHeadline lines={["Your agent", "does the", "haggling."]} className="text-[16.4vw] leading-[1.04] sm:text-[min(14.2vw,196px)]" />
          <div className="mt-10 grid grid-cols-[minmax(0,1fr)] items-start gap-12 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
            <div className="lg:sticky lg:top-10">
              <p className="max-w-[40ch] text-[19px] font-medium leading-relaxed text-ink-2 sm:text-[21px]">List something you own, or say what you want. Your agent finds the other side, negotiates with theirs, and closes inside the limits you set.</p>
              <Link href={go.href} className={`${cta} mt-8`}>{go.label}</Link>
            </div>
            <HeroDemo />
          </div>
        </section>

        <div className="space-y-2 py-10">
          <ScrollBand words={["Road bike", "Aeron chair", "PlayStation", "Film camera", "MacBook", "Stand mixer"]} className="display text-[84px] text-bid sm:text-[150px]" />
          <ScrollBand reverse words={["Sofa", "Headphones", "Standing desk", "Snowboard", "Record player", "Tent"]} className="display text-[84px] text-ask sm:text-[150px]" />
        </div>

        <section className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)] gap-1.5 px-5 py-20 sm:px-8 md:grid-cols-2">
          {([["left", "Buying", BUY, "bg-bid md:rounded-r-none"], ["right", "Selling", SELL, "bg-ask md:rounded-l-none"]] as const).map(([from, title, lines, cls]) => (
            <Close key={title} from={from} className="h-full">
              <div className={`flex h-full min-h-[480px] flex-col justify-between gap-12 rounded-[40px] p-7 text-white sm:p-11 ${cls}`}>
                <h2 className="display text-[64px] sm:text-[88px] lg:text-[112px]">{title}</h2>
                <ul className="space-y-4 text-[19px] font-semibold leading-snug sm:text-[22px]">{lines.map((l) => <li key={l} className="max-w-[26ch]">{l}</li>)}</ul>
              </div>
            </Close>))}
        </section>

        <section className="mx-auto max-w-[1100px] px-5 py-24 sm:px-8">
          <h2 className="display max-w-[13ch] text-[48px] sm:text-[88px]">You decide how far it goes.</h2>
          <div className="mt-14"><Dial /></div>
          <p className="mt-6 max-w-[60ch] text-[16px] leading-relaxed text-ink-2">Limits are checked by the database before any commitment, so the AI can&apos;t talk its way past them. One button stops everything.</p>
        </section>

        <section className="bg-surface">
          <div className="mx-auto max-w-[1100px] px-5 py-24 sm:px-8">
            <h2 className="display mb-14 max-w-[14ch] text-[48px] sm:text-[88px]">Free to list. {feeBpsForPlan("free") / 100}% when it sells.</h2>
            <FeeCalculator freeBps={feeBpsForPlan("free")} proBps={feeBpsForPlan("pro")} proCents={PRO_PRICE_CENTS} />
          </div>
        </section>

        <section className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)] items-center gap-12 px-5 py-28 sm:px-8 lg:grid-cols-2">
          <Close from="left"><h2 className="display text-[48px] sm:text-[80px]">Bring your own agent.</h2><p className="mt-6 max-w-[46ch] text-[18px] leading-relaxed text-ink-2">Already run one? Connect it through MCP or the REST API. It gets the same tools and the same limits as ours, with keys you can cancel.</p><Link href="/developers" className="mt-6 inline-block text-[18px] font-bold"><span className="meet-line">Read the docs</span></Link></Close>
          <Close from="right"><pre className="overflow-x-auto rounded-[28px] bg-ink p-7 text-[14px] leading-relaxed text-white"><code>{`POST /api/mcp
{ "method": "tools/call",
  "params": {
    "name": "create_buying_mission",
    "arguments": {
      "kind": "buy",
      "title": "PlayStation 5",
      "maxTotalCents": 40000 } } }`}</code></pre></Close>
        </section>

        <section className="mx-auto max-w-[1360px] px-5 pb-24 text-center sm:px-8">
          <h2 className="display text-[15vw] sm:text-[min(12vw,170px)]">Meet halfway.</h2>
          <Link href={go.href} className={`${cta} mt-10`}>{go.label}</Link>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-[14px] text-ink-2 sm:px-8">
        <Wordmark small />
        <p>Sandbox: payments and shipping are simulated and no money moves.</p>
        <Link href="/legal" className="font-semibold text-ink"><span className="meet-line">Terms and privacy</span></Link>
      </footer>
    </div>
  );
}
