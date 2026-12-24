import Link from "next/link";
import { ContactLine, Policy, Section } from "@/components/policy";

export const metadata = { title: "Cookie policy", description: "The few cookies Amidly uses, and what each one does." };

const ROWS = [
  ["sb-…-auth-token", "Keeps you signed in.", "Until you sign out, or up to 400 days"],
  ["ex_chatgpt_flow", "Completes sign-in with ChatGPT safely. Set only if you use it.", "10 minutes"],
  ["__stripe_mid, __stripe_sid", "Set by Stripe to prevent card fraud, only where you enter a card.", "1 year, 30 minutes"],
  ["burst:… (browser storage)", "Remembers that you've seen the animation for a finished deal.", "Until you clear it"],
];

export default function Cookies() {
  return (
    <Policy title="Cookie policy" intro="We only use cookies that Amidly needs to work. There are no advertising or tracking cookies, so there's no banner asking you to accept them.">
      <Section title="What we store">
        <div className="space-y-2">
          {ROWS.map(([name, what, how]) => (
            <dl key={name} className="rounded-[20px] bg-surface p-5">
              <dt className="break-words text-[16px] font-bold text-ink">{name}</dt>
              <dd className="mt-1">{what}</dd>
              <dd className="mt-1 text-[14px] font-semibold text-ink">{how}</dd>
            </dl>
          ))}
        </div>
      </Section>
      <Section title="Turning them off">
        <p>You can block or delete cookies in your browser&apos;s settings. Without the sign-in cookie, you can read our public pages but you can&apos;t use your account.</p>
      </Section>
      <Section title="If this changes">
        <p>If we ever add cookies that aren&apos;t essential, we&apos;ll ask first and list them here. See our <Link href="/privacy">privacy policy</Link> for everything else. Questions? <ContactLine /></p>
      </Section>
    </Policy>
  );
}
