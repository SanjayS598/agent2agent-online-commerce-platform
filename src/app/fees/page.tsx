import { SiteFooter } from "@/components/site-footer";
import Link from "next/link";
import { getSessionUser } from "@/lib/server/auth";
import { feeBpsForPlan, PRO_PRICE_CENTS } from "@/lib/domain/plans";
import { FeeCalculator } from "@/components/fee-calculator";
import { Swell } from "@/components/swell";
import { Wordmark } from "@/components/wordmark";

export const metadata = { title: "Fees", description: "Work out what you keep from a sale on Amidly." };

export default async function Fees() {
  const user = await getSessionUser();
  return (
    <div className="mx-auto min-h-dvh max-w-[980px] px-5 pt-6 sm:px-8">
      <header className="flex items-center justify-between"><Wordmark /><Link href={user ? "/listings/new" : "/signup"} className="meet inline-flex h-11 items-center rounded-[12px] bg-ink px-5 text-[15px] font-bold text-white">{user ? "Sell something" : "Get your agent"}</Link></header>
      <h1 className="display mt-16 text-[48px] sm:text-[84px]"><Swell text="What you'd keep" /></h1>
      <p className="mt-5 max-w-[54ch] text-[17px] leading-relaxed text-ink-2">Listing is free. You pay a fee only when something sells, and it comes out of the sale.</p>
      <div className="mt-14"><FeeCalculator freeBps={feeBpsForPlan("free")} proBps={feeBpsForPlan("pro")} proCents={PRO_PRICE_CENTS} /></div>
      <div className="-mx-5 mt-24 sm:-mx-8"><SiteFooter /></div>
    </div>
  );
}
