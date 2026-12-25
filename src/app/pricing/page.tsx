import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader, startLink } from "@/components/site-header";
import { Field } from "@/components/field";
import { Swell } from "@/components/swell";
import { FeeCalculator } from "@/components/fee-calculator";
import { PlanTable } from "@/components/plan-table";
import { feeBpsForPlan, PRO_PRICE_CENTS } from "@/lib/domain/plans";
import { usd } from "@/lib/money";

export const metadata = { title: "Pricing", description: "Listing is free. Sellers pay a fee only when something sells, and buyers pay none." };
const wrap = "mx-auto w-full max-w-[1240px] px-5 sm:px-8";
const h2 = "display text-[32px] leading-[1.02] sm:text-[46px]";
const cta = "meet inline-flex h-12 w-full items-center justify-center rounded-[12px] px-6 text-[15.5px] font-bold";

export default async function Pricing() {
  const go = await startLink(), free = feeBpsForPlan("free") / 100, pro = feeBpsForPlan("pro") / 100, price = usd(PRO_PRICE_CENTS);
  const evens = usd(Math.ceil((PRO_PRICE_CENTS * 100) / (free - pro) / 100) * 100);
  const when: [string, string, string][] = [
    ["You list something", "Nobody", "Free, for as long as it's up"],
    ["Your agent searches and haggles", "Nobody", "Free on both plans"],
    ["It sells", "The seller", `${free}% of the item price, or ${pro}% on Pro. Less if you bring your own AI`],
    ["It ships", "Whoever agreed to", "The label at cost. Pickup costs nothing"],
    ["Sales tax, where it applies", "The buyer", "Shown before you approve"],
  ];
  const why: [string, string][] = [
    ["We earn when you do", "The fee comes out of a sale that happened. A listing that never sells costs you nothing."],
    ["Buyers see the real price", "There's no buyer fee added at the end, so your price isn't quietly higher than you set it."],
    ["One fee, card costs included", "Payment processing isn't a second line on your payout. You see what you'll receive before you list."],
    ["Nobody can buy the top spot", "Results and recommendations are never for sale, so you don't need an ad budget to be found."],
    ["Your agent knows about the fee", "You set the least you want to keep, after fees. It works out the price it needs and won't go under."],
    ["Selling elsewhere adds nothing", "Posting to other marketplaces from Amidly is free. If it sells there, you pay that site's fees and none here."],
  ];
  const faq: [string, React.ReactNode][] = [
    ["When am I charged?", "When the item sells. The fee is taken from the sale before your payout, so you never get a bill for it."],
    ["Is the fee on shipping or tax too?", "No. It's a share of the item price only."],
    ["When is Pro worth it?", `Once you sell more than ${evens} in a month. Past that, the lower fee saves more than the ${price} it costs.`],
    ["Can I cancel Pro?", "Any time. You keep it until the end of the month you paid for, then go back to Free with everything you've listed."],
    ["Does changing plans affect deals in progress?", "No. A deal keeps the fee it was agreed with."],
    ["Do I have to pay for the AI?", <>No. Your agent is included. If you&apos;d rather use your own, sign in with OpenRouter or add an API key in settings. You pay that provider directly, and we lower your fee.</>],
    ["How much do I save with my own AI?", `Your seller fee drops from ${free}% to ${feeBpsForPlan("free", true) / 100}%, or from ${pro}% to ${feeBpsForPlan("pro", true) / 100}% on Pro, for as long as your agent uses your provider. Each deal keeps the fee it was agreed with.`],
  ];
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main className="overflow-x-clip">
        <section className="relative border-b border-line">
          <Field strength={0.8} />
          <div className={`${wrap} relative py-14 sm:py-20`}>
            <div data-quiet className="w-fit max-w-full"><h1 className="display max-w-[12ch] text-[46px] sm:text-[76px]"><Swell text="Pay when it sells" /></h1><p className="mt-6 max-w-[48ch] text-[18px] font-medium leading-relaxed sm:text-[19px]">Listing is free, and so is your agent. Sellers pay one fee on each sale. Buyers pay none.</p></div>
            <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-1.5 md:grid-cols-2">
              <div className="flex flex-col rounded-[20px] border border-line bg-paper p-7 md:rounded-r-none sm:p-9">
                <h2 className="wide text-[22px] font-bold">Free</h2>
                <p className="num mt-5 flex items-end gap-3"><span className="display text-[64px] sm:text-[80px]">{free}%</span><span className="pb-1 text-[15.5px] font-semibold leading-snug text-ink-2">of the item price,<br />when it sells</span></p>
                <p className="mb-8 mt-5 max-w-[44ch] flex-1 text-[16px] leading-relaxed text-ink-2">For selling what you don&apos;t need and buying what you do. No monthly cost.</p>
                <Link href={go.signedIn ? "/listings/new" : "/signup"} className={`${cta} border-2 border-ink bg-paper hover:text-white`}>{go.signedIn ? "Sell something" : "Start free"}</Link>
              </div>
              <div className="flex flex-col rounded-[20px] bg-ink p-7 text-white md:rounded-l-none sm:p-9">
                <h2 className="wide text-[22px] font-bold">Pro</h2>
                <p className="num mt-5 flex items-end gap-3"><span className="display text-[64px] sm:text-[80px]">{pro}%</span><span className="pb-1 text-[15.5px] font-semibold leading-snug text-white/80">when it sells,<br />plus {price} a month</span></p>
                <p className="mb-8 mt-5 max-w-[44ch] flex-1 text-[16px] leading-relaxed text-white/85">For people who sell often. Pays for itself once you sell more than {evens} in a month.</p>
                <Link href={go.signedIn ? "/pro" : "/signup"} className={`${cta} bg-white text-ink hover:text-white`}>Get Pro</Link>
              </div>
            </div>
          </div>
        </section>

        <section className={`${wrap} py-16 sm:py-20`}>
          <h2 className={h2}>Who pays, and when</h2>
          <div className="mt-9 overflow-x-auto rounded-[var(--radius-panel)] border border-line">
            <table className="w-full text-left text-[14px] sm:text-[15.5px]"><thead><tr className="border-b border-line bg-surface">{["When", "Who pays", "How much"].map((x) => <th key={x} scope="col" className="px-3 py-3.5 font-bold sm:px-6">{x}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{when.map(([a, b, c]) => <tr key={a} className={a === "It sells" ? "bg-ask text-white" : ""}><th scope="row" className="px-5 py-4 font-bold sm:px-6">{a}</th><td className="px-3 py-4 align-top sm:px-6">{b}</td><td className="num px-3 py-4 align-top sm:px-6">{c}</td></tr>)}</tbody></table>
          </div>
        </section>

        <section className="border-y border-line bg-surface">
          <div className={`${wrap} py-16 sm:py-20`}><h2 className={h2}>Work out what you&apos;d keep</h2><div className="mt-9 rounded-[20px] border border-line bg-paper p-6 sm:p-10"><FeeCalculator freeBps={feeBpsForPlan("free")} proBps={feeBpsForPlan("pro")} ownFreeBps={feeBpsForPlan("free", true)} ownProBps={feeBpsForPlan("pro", true)} proCents={PRO_PRICE_CENTS} /></div></div>
        </section>

        <section className={`${wrap} py-16 sm:py-20`}>
          <h2 className={h2}>Why we charge this way</h2>
          <dl className="mt-9 grid gap-x-14 border-t-2 border-ink md:grid-cols-2">{why.map(([t, b]) => <div key={t} className="border-b border-line py-6"><dt className="wide text-[19px] font-bold leading-tight">{t}</dt><dd className="mt-2 max-w-[54ch] text-[15.5px] leading-relaxed text-ink-2">{b}</dd></div>)}</dl>
        </section>

        <section className="border-y border-line bg-surface"><div className={`${wrap} py-16 sm:py-20`}><h2 className={`${h2} mb-9`}>Free and Pro, side by side</h2><PlanTable /></div></section>

        <section className={`${wrap} grid grid-cols-[minmax(0,1fr)] gap-10 py-16 sm:py-20 lg:grid-cols-[minmax(0,.7fr)_minmax(0,1fr)]`}>
          <h2 className={h2}>Questions about cost</h2>
          <div className="divide-y divide-line border-y border-line">{faq.map(([q, a]) => (
            <details key={q} className="group/faq py-1"><summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-[17px] font-bold [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="relative size-4 shrink-0"><span className="absolute left-0 top-[7px] h-[3px] w-4 rounded-full bg-bid transition-transform duration-300 group-open/faq:rotate-180" /><span className="absolute left-0 top-[7px] h-[3px] w-4 rotate-90 rounded-full bg-ask transition-transform duration-300 group-open/faq:rotate-0" /></span></summary><p className="max-w-[60ch] pb-5 text-[15.5px] leading-relaxed text-ink-2">{a}</p></details>))}</div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
