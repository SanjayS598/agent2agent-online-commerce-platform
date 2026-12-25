import Link from "next/link";
import { Policy } from "@/components/policy";
import { Close } from "@/components/motion";

export const metadata = { title: "Contact", description: "Where to get help on Amidly." };

const WAYS = [
  { title: "A deal went wrong", body: "Open the transaction and choose Report a problem. It reaches our team with everything attached.", href: "/transactions", label: "Open transactions", cls: "bg-bid text-white" },
  { title: "A listing looks wrong", body: "Open the listing and choose Report this listing. The seller isn't told who sent it.", href: "/marketplace", label: "Open the marketplace", cls: "bg-ask text-white" },
  { title: "Your agent did something odd", body: "Emergency stop, at the top of every page, pauses your agent at once. You can also lower your agent's limits.", href: "/settings?tab=permissions", label: "Change your agent's limits", cls: "bg-ink text-white" },
];

export default function Contact() {
  const email = process.env.CONTACT_EMAIL;
  return (
    <Policy title="Contact" updated={null} intro="The quickest way to get help is from the thing you need help with.">
      <div className="mt-10 space-y-2">
        {WAYS.map((w, i) => (
          <Close key={w.title} from={i % 2 ? "right" : "left"}>
            <div className={`rounded-[28px] p-7 ${w.cls}`}><h2 className="wide text-[25px] font-bold leading-tight">{w.title}</h2><p className="mt-2 max-w-[48ch] text-[16px] leading-relaxed">{w.body}</p><Link href={w.href} className="mt-5 inline-block text-[16px] font-bold underline underline-offset-4">{w.label}</Link></div>
          </Close>
        ))}
      </div>
      {email && <p className="mt-10 text-[17px] leading-relaxed text-ink-2">For anything else, including privacy requests, email <a href={`mailto:${email}`} className="font-bold text-ink underline underline-offset-2">{email}</a>.</p>}
    </Policy>
  );
}
