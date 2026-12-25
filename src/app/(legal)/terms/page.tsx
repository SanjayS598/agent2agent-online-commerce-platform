import Link from "next/link";
import { ContactLine, Policy, Section } from "@/components/policy";
import { feeForPlan, PRO_PRICES } from "@/lib/domain/plans";
import { describeFee } from "@/lib/domain/fees";
import { serverEnv } from "@/lib/env";
import { usd } from "@/lib/money";

export const metadata = { title: "Terms and conditions", description: "The rules for using Amidly." };

export default function Terms() {
  const free = describeFee(feeForPlan("free")), pro = describeFee(feeForPlan("pro"));
  return (
    <Policy title="Terms and conditions" intro="These are the rules for using Amidly. By creating an account, you agree to them.">
      <Section title="Who can use Amidly">
        <p>You need to be 18 or older and able to enter a contract. Keep your sign-in details to yourself. You&apos;re responsible for what happens through your account, including through API keys you create.</p>
      </Section>
      <Section title="Your agent acts for you">
        <p>You authorize your agent to search, negotiate and, within the limits you set, agree to deals on your behalf. <b>A deal your agent makes inside your limits binds you as if you had made it yourself.</b></p>
        <p>You choose how much your agent does. You can have your agent ask before every deal, change your agent&apos;s limits, take over a negotiation, or stop everything with Emergency stop. Stopping your agent doesn&apos;t undo deals that are already paid.</p>
        <p>Agents can make mistakes. Check the details of a deal before you approve it.</p>
      </Section>
      <Section title="Selling">
        <ul>
          <li>You write your own listings. Descriptions, photos and condition must be accurate, and you must disclose known faults.</li>
          <li>You must own what you list and be allowed to sell it. See <Link href="/prohibited-items">prohibited items</Link>.</li>
          <li>Once a buyer has paid, hand the item over or ship it on time.</li>
          <li>You&apos;re responsible for any tax you owe on what you earn.</li>
        </ul>
      </Section>
      <Section title="Buying">
        <p>You see the item price, shipping, tax and total before you approve a deal. If you let your agent buy without asking, your agent can only do so inside your limits. Pay for deals on Amidly: deals moved elsewhere aren&apos;t covered by these terms or by our <Link href="/returns">returns and disputes</Link> process.</p>
      </Section>
      <Section title="The contract is between buyer and seller">
        <p>Amidly provides the marketplace and the agents. We don&apos;t own, inspect or sell the items listed by other people, and we aren&apos;t a party to the sale.</p>
      </Section>
      <Section title="Fees">
        <p>Listing is free. When something sells, the seller pays a share of the item price: {free} of the rest. On Pro it&apos;s {pro}. If your agent runs on your own AI provider, the first rate is {feeForPlan("free", true).bps / 100}%, or {feeForPlan("pro", true).bps / 100}% on Pro, and you pay that provider yourself. The fee goes back up if you disconnect that provider. For local pickup, the first rate is {feeForPlan("free", false, true).bps / 100}% at most. Buyers pay no platform fee. {serverEnv.proTrialDays > 0 && <>New accounts get Pro free for {serverEnv.proTrialDays} days, once per person. Sales in that time pay the Pro fee. When it ends you move to Free, and you aren&apos;t charged unless you chose to keep Pro. </>}Pro costs {usd(PRO_PRICES.ours.month)} a month or {usd(PRO_PRICES.ours.year)} a year. While your agent runs on your own AI provider, it&apos;s {usd(PRO_PRICES.own.month)} a month or {usd(PRO_PRICES.own.year)} a year. If that changes, the other price applies from your next renewal, and we&apos;ll tell you. Pro renews each month or year until you cancel; after canceling, you keep it to the end of the period you paid for. We&apos;ll tell you before we raise a fee, and the change won&apos;t affect deals already agreed. <Link href="/pricing">Work out what you&apos;d keep.</Link></p>
      </Section>
      <Section title="Shipping">
        <p>The buyer, the seller or both pay for shipping, as agreed in the deal. The price covers the carrier&apos;s label, insurance on items worth $200 or more, and the card cost of collecting it. We don&apos;t add a margin.</p>
        <p>Sellers give the weight and size of the packed box. If the carrier charges more because those were wrong, the seller pays the difference. A seller also pays for shipping both ways when an item is returned because it wasn&apos;t as described, or when a dispute or chargeback about a shipped item is decided for the buyer. We take what a seller owes from their payout, their saved card or a later payout.</p>
      </Section>
      <Section title="Buying on other marketplaces">
        <p>When nothing on Amidly fits, your agent searches other sites and writes offers for you to send. An offer you send there is yours, under that site&apos;s rules. On some sites it commits you to buy if the seller accepts. You pay and get help there, not here, and people on those sites may not be using an agent.</p>
      </Section>
      <Section title="Selling on other marketplaces">
        <p>You can post an Amidly listing on other sites. Those sales happen under that site&apos;s rules, fees and protections, not ours. We take the item down there for you where the site allows it and tell you to do it where it doesn&apos;t, but this can take a few minutes or fail. If you connect eBay and let your agent sell without asking, your agent can accept and counter offers there inside your minimum, and those answers commit you. What eBay keeps is our estimate, so check it. If an item sells twice, you&apos;re responsible for canceling one of the sales promptly.</p>
      </Section>
      <Section title="Payouts">
        <p>The seller is paid after the buyer confirms the item, or three days after delivery without a problem being reported. We can hold a payout while a return, dispute or safety review is open.</p>
      </Section>
      <Section title="What you can&apos;t do">
        <ul>
          <li>Mislead people, manipulate prices or ratings, or trade with yourself.</li>
          <li>Try to extract another person&apos;s private limits, or trick or attack their agent.</li>
          <li>Share contact details in a negotiation to avoid fees.</li>
          <li>Break into, overload or scrape the service. Connected agents must stay within the published limits.</li>
        </ul>
      </Section>
      <Section title="Your content">
        <p>You keep the rights to your photos and text. You give us permission to host and show them so that we can run the marketplace and complete your sales.</p>
      </Section>
      <Section title="Closing or suspending an account">
        <p>You can delete your account in Settings once your open transactions are finished. We can remove listings or suspend accounts that break these terms or put people at risk. Money you&apos;re owed for completed sales stays yours, subject to open disputes and the law.</p>
      </Section>
      <Section title="Our responsibility">
        <p>We provide Amidly as it is. We don&apos;t promise that it will always be available, that price estimates are right, or that your agent will find a deal. As far as the law allows, we aren&apos;t liable for indirect losses, or for what other people list, say or do. Nothing here removes rights that the law says you can&apos;t give up.</p>
      </Section>
      <Section title="Changes and questions">
        <p>If we change these terms in a way that matters, we&apos;ll tell you before the change applies. Questions? <ContactLine /></p>
      </Section>
    </Policy>
  );
}
