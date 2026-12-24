"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AuthShellClient } from "@/components/auth/shell-client";
import { Button, Field, Input } from "@/components/ui";

export default function Reset() {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <AuthShellClient>
      <form className="w-full max-w-[380px] space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        const { error } = await supabaseBrowser().auth.updateUser({ password: pw });
        setBusy(false);
        if (error) toast.error(error.message); else { toast.success("Password updated"); router.replace("/home"); }
      }}>
        <h1 className="display mb-6 text-[40px]">Choose a new password.</h1>
        <Field label="New password" hint="At least 8 characters."><Input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
      </form>
    </AuthShellClient>
  );
}
