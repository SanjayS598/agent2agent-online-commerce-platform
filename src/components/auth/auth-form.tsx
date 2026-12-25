"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { afterSignup } from "@/lib/routes";
import { Swell } from "@/components/swell";
import { Button, Field, Input } from "@/components/ui";

const SIGN_IN_ERRORS: Record<string, string> = {
  link: "That sign-in link has expired or was already used. Try again.",
  chatgpt_unavailable: "Sign in with ChatGPT isn't set up for this environment yet. Use email instead.",
  chatgpt_denied: "ChatGPT sign-in was cancelled.",
  chatgpt_no_email: "Your ChatGPT account didn't share an email address, so we can't create an Amidly account with it.",
  chatgpt_email_in_use: "An Amidly account already uses that email. Sign in with your password, then connect ChatGPT.",
  chatgpt_failed: "ChatGPT sign-in didn't complete. Try again, or use email.",
};

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/home");

export function AuthForm({ mode, trialDays = 0 }: { mode: "login" | "signup"; trialDays?: number }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = safeNext(sp.get("next"));
  const offering = afterSignup(next) === next, carry = next === "/home" ? "" : `?next=${encodeURIComponent(next)}`;
  const linkError = SIGN_IN_ERRORS[sp.get("error") ?? ""];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const sb = supabaseBrowser();
    if (mode === "login") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { setError(error.message === "Invalid login credentials" ? "That email and password don't match an account." : error.message); setBusy(false); return; }
      router.replace(next); router.refresh();
    } else {
      if (password.length < 8) { setError("Use at least 8 characters for your password."); setBusy(false); return; }
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(afterSignup(next))}` } });
      if (error) { setError(error.message); setBusy(false); return; }
      if (!data.session) { toast.success("Check your email to confirm your account."); setBusy(false); return; }
      router.replace(afterSignup(next)); router.refresh();
    }
  }

  async function oauth(provider: "google" | "apple") {
    const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider, options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) toast.error(error.message.includes("not enabled") ? `${provider === "google" ? "Google" : "Apple"} sign-in isn't configured for this environment yet. Use email instead.` : error.message);
  }

  return (
    <div className="w-full max-w-[380px]">
      <h1 className="display text-[52px] sm:text-[64px]"><Swell text={mode === "login" ? "Welcome back" : "Meet your agent"} /></h1>
      <p className="mt-4 text-[16px] text-ink-2">{mode === "login" ? "Sign in to see what your agent has been up to." : offering ? "Create an account and your agent takes your offer from here." : "Create an account. Setup takes about two minutes."}</p>
      <div className="mt-8 grid grid-cols-2 gap-2">
        <Button variant="secondary" type="button" onClick={() => oauth("google")}>
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"/></svg>
          Google
        </Button>
        <Button variant="secondary" type="button" onClick={() => oauth("apple")}>
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path d="M16.4 12.6c0-2.5 2-3.7 2.1-3.7a4.6 4.6 0 0 0-3.6-2c-1.5-.2-3 .9-3.7.9-.8 0-2-.9-3.3-.9a4.9 4.9 0 0 0-4.1 2.5c-1.8 3-.5 7.6 1.3 10.1.8 1.2 1.8 2.6 3.1 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.2-1.3 3-2.5a10 10 0 0 0 1.4-2.8 4.3 4.3 0 0 1-2.8-4.2ZM14 5.3A4.3 4.3 0 0 0 15 2a4.5 4.5 0 0 0-2.9 1.5 4.1 4.1 0 0 0-1 3.1A3.7 3.7 0 0 0 14 5.3Z"/></svg>
          Apple
        </Button>
      </div>
      <a href={`/auth/chatgpt?next=${encodeURIComponent(next)}`} className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border-2 border-line-2 bg-white text-[14.5px] font-semibold transition-[border,transform] duration-200 hover:border-ink active:scale-x-[1.03] active:scale-y-[0.93]">
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3.5a4.2 4.2 0 0 1 4.1 3.3 4.2 4.2 0 0 1 3.4 6.1 4.2 4.2 0 0 1-3 7.1 4.2 4.2 0 0 1-6.9.9 4.2 4.2 0 0 1-5.2-4.8 4.2 4.2 0 0 1 1.3-7.4A4.2 4.2 0 0 1 12 3.5Z"/><path d="m9 9.5 3-1.7 3 1.7v5l-3 1.7-3-1.7Z"/></svg>
        Continue with ChatGPT
      </a>
      {linkError && <p role="alert" className="mt-4 rounded-[10px] bg-bad-soft px-3 py-2 text-[13.5px] text-bad">{linkError}</p>}
      <div className="my-6 flex items-center gap-3 text-[14px] font-semibold text-ink-2"><span className="fill h-[3px] flex-1 rounded-full bg-bid" />or with email<span className="fill fill-r h-[3px] flex-1 rounded-full bg-ask" /></div>
      <form onSubmit={submit} className="space-y-4">
        {mode === "signup" && <Field label="Your name"><Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></Field>}
        <Field label="Email"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Field label="Password" hint={mode === "signup" ? "At least 8 characters." : undefined}>
          <Input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
        </Field>
        {error && <p role="alert" className="rounded-[10px] bg-bad-soft px-3 py-2 text-[13.5px] text-bad">{error}</p>}
        {mode === "signup" && trialDays > 0 && <p className="rounded-[14px] bg-bid-soft px-4 py-3 text-[14.5px] font-semibold leading-snug">Your first {trialDays} days are on Pro, free. No card needed.</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>{mode === "login" ? "Sign in" : "Create account"}</Button>
        {mode === "signup" && <p className="text-[13px] leading-relaxed text-ink-2">By creating an account, you confirm you&apos;re 18 or older and agree to the <Link href="/terms" className="font-bold text-ink underline underline-offset-2">terms</Link> and <Link href="/privacy" className="font-bold text-ink underline underline-offset-2">privacy policy</Link>.</p>}
      </form>
      <div className="mt-6 flex justify-between text-[13.5px]">
        {mode === "login" ? <><Link href={`/signup${carry}`} className="font-bold"><span className="meet-line">Create an account</span></Link><Link href="/forgot" className="font-semibold text-ink-2"><span className="meet-line">Forgot password?</span></Link></>
          : <span className="text-muted">Already have an account? <Link href={`/login${carry}`} className="font-bold text-ink"><span className="meet-line">Sign in</span></Link></span>}
      </div>
    </div>
  );
}
