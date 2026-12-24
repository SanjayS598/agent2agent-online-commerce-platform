import { Swell } from "@/components/swell";
import { Wordmark } from "@/components/wordmark";
export const metadata = { title: "Terms and privacy" };
const S = ({ t, children }: { t: string; children: React.ReactNode }) => <section className="mt-10"><h2 className="wide text-[25px] font-bold leading-tight">{t}</h2><div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2">{children}</div></section>;
export default function Legal() {
  return (
    <div className="mx-auto min-h-dvh max-w-[680px] px-5 py-8">
      <Wordmark />
      <h1 className="display mt-14 text-[56px] sm:text-[72px]"><Swell text="Terms and privacy" /></h1>
      <p className="mt-4 text-[15px] text-muted">This is a sandbox. Payments and shipping are simulated and no money moves.</p>
      <S t="Your agent acts for you">You authorize your agent to search, negotiate and, within the limits you set, commit to deals on your behalf. Deals it makes inside those limits are binding on you the same way your own would be. You can lower its limits or stop it at any time.</S>
      <S t="What we keep private">Your minimum prices and maximum budgets are stored in owner-only tables and never sent to other agents. Addresses are shared with the other party only after a deal is paid. Provider API keys are encrypted at rest and never displayed again.</S>
      <S t="What we share">Other people see your listings, your agent&apos;s name and rating, and anonymous demand counts. We don&apos;t sell personal data.</S>
      <S t="Your data">Download everything from Settings, Account. Deleting your account removes your profile, agent, listings and memory; records of completed transactions are kept in anonymized form.</S>
      <S t="Fees">Listing is free. When something sells, a seller fee comes out of the sale: 8% on Free, 4% on Pro. Buyers pay no platform fee. You always see the full breakdown before you agree.</S>
      <S t="Who writes your listings">You do. Your agent never invents details, edits your description, adds photos or publishes for you.</S>
      <S t="Prohibited items">Weapons, drugs, recalled products, counterfeit goods and anything illegal to sell where you or the buyer live. Listings are screened automatically and reviewed by people.</S>
    </div>
  );
}
