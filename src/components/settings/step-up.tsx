"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { ApiError } from "@/lib/client/api";
import { Button, Dialog, Input } from "@/components/ui";

type Run = <T>(fn: (password?: string) => Promise<T>, why?: string) => Promise<T>;
const Ctx = createContext<Run | null>(null);

/** Retries a sensitive call with the user's password when the server asks for step-up authentication. */
export function StepUpProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ fn: (p?: string) => Promise<unknown>; resolve: (v: unknown) => void; reject: (e: unknown) => void } | null>(null);

  const run: Run = useCallback(async (fn, reason) => {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ApiError) || e.code !== "reauth_required") throw e;
      return new Promise((resolve, reject) => { pending.current = { fn, resolve: resolve as (v: unknown) => void, reject }; setWhy(reason ?? "This gives your agent more authority."); setPw(""); setErr(null); setOpen(true); });
    }
  }, []);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!pending.current) return;
    setBusy(true); setErr(null);
    try { const v = await pending.current.fn(pw); pending.current.resolve(v); pending.current = null; setOpen(false); }
    catch (x) { if (x instanceof ApiError && (x.code === "reauth_failed" || x.code === "reauth_required")) setErr(x.message); else { pending.current?.reject(x); pending.current = null; setOpen(false); } }
    finally { setBusy(false); setPw(""); }
  }
  return (
    <Ctx.Provider value={run}>
      {children}
      <Dialog open={open} onOpenChange={(o) => { if (!o && pending.current) { pending.current.reject(new ApiError(0, "canceled", "Canceled")); pending.current = null; } setOpen(o); }} title="Confirm it's you" description={why}>
        <form onSubmit={confirm} className="space-y-4">
          <div className="flex items-center gap-3 rounded-[12px] bg-surface px-4 py-3 text-[13px] text-ink-2"><ShieldCheck className="size-4 shrink-0" />We ask for your password whenever your agent gets more power to spend or act.</div>
          <Input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" aria-label="Password" aria-invalid={!!err} />
          {err && <p className="text-[13px] text-bad">{err}</p>}
          <Button type="submit" className="w-full" loading={busy} disabled={!pw}>Confirm</Button>
        </form>
      </Dialog>
    </Ctx.Provider>
  );
}
export const useStepUp = () => { const c = useContext(Ctx); if (!c) throw new Error("StepUpProvider missing"); return c; };
