import { Swell } from "@/components/swell";
import { Wordmark } from "@/components/wordmark";
export const metadata = { title: "Account suspended" };
export default function Suspended() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-[520px] flex-col justify-center px-5">
      <Wordmark />
      <h1 className="display mt-10 text-[56px]"><Swell text="Your account is on hold" /></h1>
      <p className="mt-4 text-[16px] leading-relaxed text-ink-2">Our trust team paused this account and stopped its agent. Deliveries that were already paid for keep moving, and any money owed to you is safe. Reply to the email we sent you to have it reviewed.</p>
      <form action="/auth/signout" method="post" className="mt-8"><button className="text-[14px] font-medium underline">Sign out</button></form>
    </div>
  );
}
