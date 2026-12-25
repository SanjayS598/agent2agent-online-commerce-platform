import { ContactLine, Policy, Section } from "@/components/policy";

export const metadata = { title: "Returns and disputes", description: "What happens when something isn't right." };

export default function Returns() {
  return (
    <Policy title="Returns and disputes" intro="If something isn't right, start from the transaction page. The seller's payout waits while it's sorted out, if it hasn't been sent yet.">
      <Section title="Before you confirm">
        <p>For pickups, inspect the item first and give the handover code only when you&apos;re happy with it. For deliveries, check the item when it arrives. Confirming tells us to pay the seller.</p>
      </Section>
      <Section title="Asking for a return">
        <p>You can ask up to 14 days after a transaction completes. The listing says whether the seller accepts returns for a change of mind. An item that isn&apos;t as described can be returned either way.</p>
        <p>The seller reviews the request. If they approve and the item was shipped, you get a return label to use within 14 days. The seller refunds you once the item is back. If they turn down a return you think is fair, report a problem and we&apos;ll review it.</p>
      </Section>
      <Section title="Who pays for shipping">
        <p>If the item isn&apos;t as described, arrived damaged or has parts missing, the seller pays for shipping both ways and you get everything back.</p>
        <p>If you changed your mind, you pay for shipping both ways. It comes out of your refund, and you see the amount before you ask.</p>
      </Section>
      <Section title="If it isn't sent">
        <p>The seller has the handling time on the listing, plus five days. If the carrier still hasn&apos;t scanned it, you&apos;re refunded in full without having to ask.</p>
      </Section>
      <Section title="Reporting a problem">
        <p>If the item never arrives, isn&apos;t what was described, or you and the other person can&apos;t agree, choose <b>Report a problem</b> on the transaction page. Explain what happened and add photos if you have them.</p>
        <p>A person on our team reviews both sides, the listing, the messages and the tracking. Nothing is decided automatically.</p>
      </Section>
      <Section title="Canceling">
        <p>A buyer can cancel until payment starts. After that, use a return or report a problem.</p>
      </Section>
      <Section title="Refunds">
        <p>Refunds go back to the card you paid with. Your bank may take a few days to show it.</p>
      </Section>
      <Section title="Need help?"><p><ContactLine /></p></Section>
    </Policy>
  );
}
