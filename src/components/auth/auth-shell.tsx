import Link from "next/link";
import { POLICIES } from "@/lib/routes";
import { Wordmark } from "@/components/wordmark";
import { AuthScene } from "./auth-scene";

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Wordmark />
        <div className="flex flex-1 items-center justify-center py-12">{children}</div>
        <nav aria-label="Policies" className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] font-semibold text-ink-2">{POLICIES.slice(0, 3).map((p) => <Link key={p.href} href={p.href}><span className="meet-line">{p.label}</span></Link>)}</nav>
      </div>
      <AuthScene />
    </div>
  );
}
