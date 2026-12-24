import { Policy, Section } from "@/components/policy";

export const metadata = { title: "Prohibited items", description: "What can't be sold on Amidly." };

export default function Prohibited() {
  return (
    <Policy title="Prohibited items" intro="Some things can't be listed, bought or traded on Amidly, by you or by your agent.">
      <Section title="Never allowed">
        <ul>
          <li>Firearms, ammunition, explosives and other weapons</li>
          <li>Illegal drugs, prescription medicine and medical devices that need a prescription</li>
          <li>Counterfeits, replicas sold as branded goods, and pirated media</li>
          <li>Stolen property, or items with the serial number removed</li>
          <li>Recalled products, and items that are unsafe to use</li>
          <li>Alcohol, tobacco, vapes and hazardous materials</li>
          <li>Animals, and products from protected species</li>
          <li>Government IDs, accounts, personal data, and anything that exploits people</li>
          <li>Anything illegal to sell where you or the buyer live</li>
        </ul>
      </Section>
      <Section title="What we do about it">
        <p>Listings are checked for prohibited terms when they&apos;re published, and people review what gets reported. We can take a listing down, cancel its deals and suspend the account. We may tell the authorities when the law requires it.</p>
      </Section>
      <Section title="Seen something?">
        <p>Open the listing and choose <b>Report this listing</b>. The seller isn&apos;t told who sent it.</p>
      </Section>
    </Policy>
  );
}
