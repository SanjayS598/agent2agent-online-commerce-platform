import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader, startLink } from "@/components/site-header";
import { Field } from "@/components/field";
import { Swell } from "@/components/swell";
import { ProPrice } from "@/components/pro-price";
import { FeeCalculator } from "@/components/fee-calculator";
import { PlanTable } from "@/components/plan-table";
import { serverEnv } from "@/lib/env";
import { feeForPlan, PRO_PRICES, proPaysOffAt } from "@/lib/domain/plans";
import { usd } from "@/lib/money";

export const metadata = { title: "Pricing", description: "Listing is free. Sellers pay a fee only when something sells, and buyers pay none." };
const wrap = "mx-auto w-full max-w-[1240px] px-5 sm:px-8";
const h2 = "display text-[32px] leading-[1.02] sm:text-[46px]";
const cta = "meet inline-flex h-12 w-full items-center justify-center rounded-[12px] px-6 text-[15.5px] font-bold";

export default async function Pricing() {
  const go = await startLink(), freeRate = feeForPlan("free"), proRate = feeForPlan("pro"), free = freeRate.bps / 100, pro = proRate.bps / 100, over = freeRate.overBps / 100, tier = usd(freeRate.tierCents), pickup = feeForPlan("free", false, true).bps / 100, price = usd(PRO_PRICES.ours.month), yearly = usd(PRO_PRICES.ours.year);
  const evens = proPaysOffAt(), days = serverEnv.proTrialDays;
  const when: [string, string, string][] = [
    ["You list something", "Nobody", "Free, for as long as it's up"],
    ["Your agent searches and haggles", "Nobody", "Free on both plans"],
    ["It sells", "The seller", `${free}% of the first ${tier}, then ${over}%. Less on Pro, with your own AI, or for pickup`],
    ["It ships", "Whoever agreed to", "The carrier's price, insurance from $200 and the card cost. Pickup costs nothing"],
    ["Sales tax, where it applies", "The buyer", "Shown before you approve"],
  ];
  const why: [string, string][] = [
    ["Priced to cover costs", `The fee pays for card processing, hosting and the AI. Above ${tier}, you pay ${over}%, about what the card payment costs.`],
    ["Nothing until it sells", "The fee comes out of a sale that happened. A listing that never sells costs you nothing."],
    ["Buyers see the real price", "There's no buyer fee added at the end, so your price isn't quietly higher than you set it."],
    ["Nobody can buy the top spot", "Results and recommendations are never for sale, so you don't need an ad budget to be found."],
    ["Your agent knows about the fee", "You set the least you want to keep, after fees. Your agent works out the price that takes and won't go under."],
    ["Selling elsewhere adds nothing", "Posting to other marketplaces from Amidly is free. If it sells there, you pay that site's fees and none here."],
  ];
  const faq: [string, React.ReactNode][] = [
    ["When am I charged?", "When the item sells. The fee is taken from the sale before your payout, so you never get a bill for it."],
    ["Why is the fee lower on bigger sales?", `Part of what a sale costs us is the same at any price, like the fixed charge on every card payment. The first ${tier} covers that. Above it, ${over}% is about what card processing takes, so that's all we ask.`],
    ["What about local pickup?", `The first ${tier} is ${pickup}% instead of ${free}%, since nothing needs shipping.`],
    ["Is the fee on shipping or tax too?", "No. It's a share of the item price only."],
    ["When is Pro worth it?", `Once you sell more than ${evens} things a month at ${tier} or more. Past that, the lower fee saves more than the ${price} a month it costs.`],
    ...(days > 0 ? [["What happens when the free trial ends?", `Every new account starts with ${days} days of Pro. We don't ask for a card, so you move to Free and nothing is charged. Your listings stay up and your agent still gets you at least the minimum you set. Sales during the trial pay the Pro fee.`] as [string, string]] : []),
    ["Why is paying by the year cheaper?", `Card processors charge a fixed amount every time you pay, so one payment a year costs less than twelve. We pass that on: ${yearly} a year instead of ${usd(PRO_PRICES.ours.month * 12)}.`],
    ["Can I cancel Pro?", "Any time. You keep it until the end of the month or year you paid for, then go back to Free with everything you've listed."],
    ["Does changing plans affect deals in progress?", "No. A deal keeps the fee it was agreed with."],
    ["Do I have to pay for the AI?", <>No. Your agent is included. If you&apos;d rather use your own, sign in with OpenRouter or add an API key in settings. You pay that provider directly, and we lower your fee.</>],
    ["How much do I save with my own AI?", `On Free, the fee on the first ${tier} of each sale drops from ${free}% to ${feeForPlan("free", true).bps / 100}%${feeForPlan("free", true).bps === proRate.bps ? ", the same as Pro" : ""}, or from ${pro}% to ${feeForPlan("pro", true).bps / 100}% on Pro, for as long as your agent uses your provider. Pro itself drops from ${price} to ${usd(PRO_PRICES.own.month)} a month${PRO_PRICES.own.month * 2 === PRO_PRICES.ours.month ? ", half price" : ""}. Each deal keeps the fee it was agreed with.`],
  ];
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main className="overflow-x-clip">
        <section className="relative border-b border-line">
          <Field strength={0.8} />
          <div className={`${wrap} relative py-14 sm:py-20`}>
            <div data-quiet className="w-fit max-w-full"><h1 className="display max-w-[12ch] text-[46px] sm:text-[76px]"><Swell text="Pay when it sells" /></h1><p className="mt-6 max-w-[48ch] text-[18px] font-medium leading-relaxed sm:text-[19px]">Listing is free, and so is your agent. Sellers pay one fee on each sale. Buyers pay none.{days > 0 && ` Your first ${days} days are on Pro, free, with no card.`}</p></div>
            <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-1.5 md:grid-cols-2">
              <div className="flex flex-col rounded-[20px] border border-line bg-paper p-7 md:rounded-r-none sm:p-9">
                <h2 className="wide text-[22px] font-bold">Free</h2>
                <p className="num mt-5 flex items-end gap-3"><span className="display text-[64px] sm:text-[80px]">{free}%</span><span className="pb-1 text-[15.5px] font-semibold leading-snug text-ink-2">of the first {tier},<br />then {over}%</span></p>
                <p className="mb-8 mt-5 max-w-[44ch] flex-1 text-[16px] leading-relaxed text-ink-2">For selling what you don&apos;t need and buying what you do. No monthly cost. <b className="text-ink">Bring your own AI and it&apos;s {feeForPlan("free", true).bps / 100}%{feeForPlan("free", true).bps === proRate.bps ? ", the Pro rate, for nothing a month" : ""}.</b></p>
                <Link href={go.signedIn ? "/listings/new" : "/signup"} className={`${cta} border-2 border-ink bg-paper hover:text-white`}>{go.signedIn ? "Sell something" : "Start free"}</Link>
              </div>
              <div className="flex flex-col rounded-[20px] bg-ink p-7 text-white md:rounded-l-none sm:p-9">
                <h2 className="wide text-[22px] font-bold">Pro</h2>
                <ProPrice tier={tier} over={over} days={days} ours={{ pct: pro, ...PRO_PRICES.ours, paysOffAt: evens }} own={{ pct: feeForPlan("pro", true).bps / 100, ...PRO_PRICES.own, paysOffAt: proPaysOffAt(true) }} />
                <Link href={go.signedIn ? "/pro" : "/signup"} className={`${cta} bg-white text-ink hover:text-white`}>{days > 0 && !go.signedIn ? "Try Pro free" : "Get Pro"}</Link>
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
          <div className={`${wrap} py-16 sm:py-20`}><h2 className={h2}>Work out what you&apos;d keep</h2><div className="mt-9 rounded-[20px] border border-line bg-paper p-6 sm:p-10"><FeeCalculator rates={{ free: freeRate, pro: proRate, ownFree: feeForPlan("free", true), ownPro: feeForPlan("pro", true) }} pickupBps={feeForPlan("free", false, true).bps} prices={PRO_PRICES} paysOffAt={{ ours: evens, own: proPaysOffAt(true) }} /></div></div>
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
