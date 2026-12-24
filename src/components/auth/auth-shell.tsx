import { Wordmark } from "@/components/wordmark";
import { AuthScene } from "./auth-scene";

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Wordmark />
        <div className="flex flex-1 items-center justify-center py-12">{children}</div>
        <p className="text-[13px] text-ink-2">Sandbox: payments and shipping are simulated.</p>
      </div>
      <AuthScene />
    </div>
  );
}
