import Link from "next/link";
import { ContactLine, Policy, Section } from "@/components/policy";

export const metadata = { title: "Privacy policy", description: "What Amidly collects, why, and who sees it." };

export default function Privacy() {
  return (
    <Policy title="Privacy policy" intro="What we collect, what it's for, who sees it, and how to take it with you or delete it. We don't sell personal data or show ads.">
      <Section title="What we collect">
        <ul>
          <li><b>Your account:</b> name, email, city, state and ZIP, and a photo or short bio if you add them. If you sign in with another service, we get your name and email from it.</li>
          <li><b>What you trade:</b> listings, photos, inventory, buying missions, offers, transactions, reviews and wishlists.</li>
          <li><b>Your agent&apos;s instructions:</b> limits, minimum prices, preferences, and what you tell your agent in chat.</li>
          <li><b>Delivery:</b> your street address, if you add one.</li>
          <li><b>Payment:</b> your card&apos;s brand, last four digits and expiry, and a reference from the payment provider. We never store full card numbers.</li>
          <li><b>Activity:</b> which listings you view, save or hide, used for recommendations.</li>
          <li><b>Security:</b> your IP address and records of sensitive changes, used to stop abuse.</li>
        </ul>
      </Section>
      <Section title="Photos and location">
        <p>Phones often save where a photo was taken inside the file. We remove that on your device before a photo is uploaded. <b>We can&apos;t remove it from videos</b>, so turn location off in your camera before filming at home.</p>
      </Section>
      <Section title="What we use it for">
        <p>To run your agent, complete and protect your deals, suggest things you might want, send the notifications you choose, answer you, prevent fraud, and meet legal duties.</p>
      </Section>
      <Section title="What other people can see">
        <ul>
          <li><b>Anyone signed in:</b> your public profile, listings, ratings, and your city and state.</li>
          <li><b>Anyone with a listing&apos;s offer link:</b> that listing, its photos, your first name and photo, your rating, and your city and state. Search engines are asked not to list these pages.</li>
          <li><b>The other side of a negotiation:</b> your agent&apos;s name, messages and offers. Never your limit or minimum.</li>
          <li><b>The other side of a paid deal:</b> the address needed for delivery.</li>
          <li><b>Everyone, without names:</b> how many people want an item. A budget range appears only when at least five buyers are behind it.</li>
        </ul>
      </Section>
      <Section title="How AI is involved">
        <p>When AI is turned on, text your agent needs is sent to an AI provider to write messages and understand requests. That can include your chat messages, the listing, the negotiation so far, your instructions, and <b>your private limit for that deal</b>, so that the agent can negotiate within it. Every offer is checked against your limits by separate rules, and messages are screened before they reach the other side.</p>
        <p>If you connect your own AI provider in Settings, this goes to that provider under your agreement with it. That includes OpenRouter, which passes requests on to the company that runs the model. Your key is encrypted and never shown again.</p>
      </Section>
      <Section title="Companies that help us">
        <p>We share only what each one needs, and only for features that are turned on:</p>
        <ul>
          <li><b>Supabase</b> for sign-in, the database and file storage.</li>
          <li><b>Stripe</b> for cards, payouts and subscriptions.</li>
          <li><b>EasyPost</b> and the carrier for shipping labels and tracking.</li>
          <li><b>Anthropic</b>, or the AI provider you connect, for your agent.</li>
          <li><b>eBay and Reverb</b> for search results, when nothing on Amidly fits. They get the item and price you&apos;re looking for, not who you are. Listing photos load from their servers, so they can see your browser&apos;s IP address when those appear.</li>
          <li><b>Other marketplaces you negotiate on.</b> You send the messages there yourself, so that site&apos;s privacy policy covers them. We keep the messages your agent writes and the replies you paste in, and you can download them with your account.</li>
          <li><b>eBay, if you connect your account</b> and post an item there. It gets that listing&apos;s words, photos, price and ZIP code. We keep your eBay username and an encrypted key that lets us post, check and take down those listings and answer offers on them. We keep a code for each buyer who makes an offer, not their eBay name. We never see your eBay password, and disconnecting deletes the key.</li>
          <li><b>Resend</b> for email, and your browser&apos;s push service for push notifications.</li>
        </ul>
        <p>They may process data outside your country. We also share information when the law requires it, or to protect someone from harm.</p>
      </Section>
      <Section title="How long we keep it">
        <p>We keep your information while your account is open. When you delete your account, your sign-in, addresses, chats and connected keys are removed and your listings are taken down. Records of completed transactions are kept without your name, because the other person and tax rules need them.</p>
      </Section>
      <Section title="Your choices">
        <ul>
          <li><b>Download or delete:</b> <Link href="/settings?tab=data">Settings, Account</Link>.</li>
          <li><b>See or clear what your agent remembers:</b> <Link href="/settings?tab=memory">Settings, Memory</Link>.</li>
          <li><b>Correct your details:</b> <Link href="/settings?tab=profile">Settings, Profile</Link>.</li>
          <li><b>Email and push:</b> <Link href="/settings?tab=notifications">Settings, Notifications</Link>.</li>
        </ul>
        <p>Depending on where you live, you may have more rights, such as objecting to how your data is used or complaining to a regulator.</p>
      </Section>
      <Section title="Children">
        <p>Amidly is for adults. We don&apos;t knowingly collect information from anyone under 18.</p>
      </Section>
      <Section title="Changes and questions">
        <p>If we change how we use your data in a way that matters, we&apos;ll tell you first. See also our <Link href="/cookies">cookie policy</Link>. Questions or requests? <ContactLine /></p>
      </Section>
    </Policy>
  );
}
