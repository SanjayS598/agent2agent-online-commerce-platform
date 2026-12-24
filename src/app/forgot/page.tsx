"use client";
import { useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AuthShellClient } from "@/components/auth/shell-client";
import { Swell } from "@/components/swell";
import { Button, Field, Input } from "@/components/ui";

export default function Forgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <AuthShellClient>
      <div className="w-full max-w-[380px]">
        <h1 className="display text-[52px]"><Swell text="Reset your password" /></h1>
        {sent ? <p className="mt-4 text-[15px] leading-relaxed text-ink-2">If an account exists for {email}, a reset link is on its way. It expires in an hour.</p> : (
          <form className="mt-8 space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await supabaseBrowser().auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/auth/callback?next=/auth/reset` }); setBusy(false); setSent(true); }}>
            <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Button type="submit" size="lg" className="w-full" loading={busy}>Send reset link</Button>
          </form>
        )}
        <Link href="/login" className="mt-6 inline-block text-[15px] font-bold"><span className="meet-line">Back to sign in</span></Link>
      </div>
    </AuthShellClient>
  );
}
