"use client";
import { Wordmark } from "@/components/wordmark";
export function AuthShellClient({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh flex-col px-6 py-6 sm:px-10"><Wordmark /><div className="flex flex-1 items-center justify-center py-12">{children}</div></div>;
}
