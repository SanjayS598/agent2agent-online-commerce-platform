"use client";
import { signOut } from "@/lib/client/sign-out";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, motion } from "motion/react";
import { Compass, Bell, LogOut, OctagonX, Play, Search, Settings, Code2 } from "lucide-react";
import { toast } from "sonner";
import { api, timeAgo } from "@/lib/client/api";
import { Button, Dialog, Switch, UserAvatar } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";
import { cn } from "@/lib/cn";

type Notif = { id: string; category?: "action" | "important" | "opportunity" | "activity"; priority: "action" | "important" | "info"; title: string; body: string; link: string | null; read_at: string | null; created_at: string };

export function Topbar({ unread, agentStatus, userName, avatarUrl }: { unread: number; agentStatus: string; userName: string; avatarUrl: string | null }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [stopOpen, setStopOpen] = useState(false);
  const [revoke, setRevoke] = useState(true);
  const [busy, setBusy] = useState(false);
  const paused = agentStatus !== "active";

  async function stop() {
    setBusy(true);
    try { const r = await api<{ pausedMissions: number; canceledDeals: number; revokedKeys: number }>("/api/agent/stop", { body: { keepKeys: !revoke } }); toast.success("Everything is stopped", { description: `${r.pausedMissions} mission${r.pausedMissions === 1 ? "" : "s"} paused, ${r.canceledDeals} unpaid deal${r.canceledDeals === 1 ? "" : "s"} canceled, ${r.revokedKeys} outside key${r.revokedKeys === 1 ? "" : "s"} revoked.` }); setStopOpen(false); router.refresh(); } finally { setBusy(false); }
  }
  async function resume() {
    setBusy(true);
    try { await api("/api/agent/resume", { method: "POST" }); toast.success("Agent resumed"); router.refresh(); } finally { setBusy(false); }
  }

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-3 px-4 sm:px-8">
        <div className="lg:hidden"><Wordmark href="/home" small /></div>
        <form className="relative hidden max-w-[420px] flex-1 sm:block" onSubmit={(e) => { e.preventDefault(); const was = new URLSearchParams(location.pathname === "/marketplace" ? location.search : ""), to = new URLSearchParams({ view: "products", q }); for (const k of ["near", "miles"]) { const v = was.get(k); if (v) to.set(k, v); } router.push(`/marketplace?${to}`); }}>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the marketplace" aria-label="Search the marketplace"
            className="h-11 w-full rounded-[12px] border-2 border-transparent bg-surface pl-10 pr-3 text-[14.5px] font-medium transition-[border,box-shadow] placeholder:text-faint focus:border-ink focus:bg-paper focus:shadow-[-4px_0_0_-1px_var(--color-bid),4px_0_0_-1px_var(--color-ask)] focus:outline-none" />
        </form>
        <div className="ml-auto flex items-center gap-1.5">
          {paused ? (
            <Button size="sm" variant="primary" onClick={resume} loading={busy}><Play className="size-3.5" />Resume agent</Button>
          ) : (
            <Button size="sm" variant="ghost" data-tour="stop" onClick={() => setStopOpen(true)} className="text-bad hover:bg-bad-soft hover:text-bad"><OctagonX className="size-4" /><span className="hidden sm:inline">Emergency stop</span></Button>
          )}
          <Notifications unread={unread} />
          <Dropdown.Root>
            <Dropdown.Trigger className="rounded-full outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-ink" aria-label="Account menu"><UserAvatar name={userName} src={avatarUrl} size={36} /></Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content align="end" sideOffset={8} className="z-50 min-w-[200px] rounded-[14px] border border-line bg-paper p-1.5 shadow-[0_16px_48px_-12px_rgba(0,0,0,.2)]">
                <Dropdown.Item asChild><Link href="/profile" className="flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 outline-none data-[highlighted]:bg-surface"><UserAvatar name={userName} src={avatarUrl} size={32} /><span className="min-w-0"><span className="block truncate text-[13.5px] font-semibold">{userName}</span><span className="block text-[12px] text-muted">View your profile</span></span></Link></Dropdown.Item>
                <Dropdown.Separator className="my-1 h-px bg-line" />
                {[{ href: "/settings", icon: Settings, label: "Settings" }, { href: "/home?tour=1", icon: Compass, label: "Take the tour" }, { href: "/developers", icon: Code2, label: "Developers" }].map((i) => (
                  <Dropdown.Item key={i.href} asChild><Link href={i.href} className="flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13.5px] outline-none data-[highlighted]:bg-surface"><i.icon className="size-4 text-muted" />{i.label}</Link></Dropdown.Item>
                ))}
                <Dropdown.Separator className="my-1 h-px bg-line" />
                <Dropdown.Item onSelect={() => { void signOut(); }} className="flex w-full cursor-default items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13.5px] outline-none data-[highlighted]:bg-surface"><LogOut className="size-4 text-muted" />Sign out</Dropdown.Item>
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>
        </div>
      </div>
      <Dialog open={stopOpen} onOpenChange={setStopOpen} title="Stop your agent?" description="Every mission, listing and negotiation pauses, deals that aren't paid yet are canceled, and money held for them is released. Deliveries already paid for keep moving.">
        <Switch checked={revoke} onCheckedChange={setRevoke} label="Revoke outside access" description="Turns off every API key, so agents you run elsewhere lose access too." />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setStopOpen(false)}>Keep running</Button>
          <Button variant="danger" onClick={stop} loading={busy}><OctagonX className="size-4" />Stop everything</Button>
        </div>
      </Dialog>
    </header>
  );
}

const CATS = [["action", "Action required"], ["important", "Important"], ["opportunity", "Opportunities"], ["activity", "Activity"]] as const;
function Notifications({ unread }: { unread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[] | null>(null);
  const [count, setCount] = useState(unread);
  useEffect(() => setCount(unread), [unread]);
  useEffect(() => { if (open) api<{ notifications: Notif[]; unread: number }>("/api/notifications", { quiet: true }).then((r) => { setItems(r.notifications); setCount(r.unread); }).catch(() => {}); }, [open, unread]);
  async function readAll() { await api("/api/notifications", { body: { all: true }, quiet: true }); setCount(0); setItems((x) => x?.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })) ?? null); router.refresh(); }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="relative grid size-10 place-items-center rounded-full text-ink-2 hover:bg-surface" aria-label={`Notifications${count ? `, ${count} unread` : ""}`}>
        <motion.span key={count} animate={count ? { rotate: [0, -20, 16, -10, 6, 0] } : undefined} transition={{ duration: 0.7 }}><Bell className="size-5" strokeWidth={2.2} /></motion.span>
        <AnimatePresence>{count > 0 && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="num absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-ask px-1 text-[10px] font-semibold text-white">{count > 99 ? "99+" : count}</motion.span>}</AnimatePresence>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="z-50 w-[min(380px,calc(100vw-24px))] rounded-[16px] border border-line bg-paper shadow-[0_16px_48px_-12px_rgba(0,0,0,.2)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="wide text-[18px] font-bold">Notifications</p>
            {count > 0 && <button onClick={readAll} className="text-[12.5px] font-medium text-muted hover:text-ink">Mark all read</button>}
          </div>
          <div className="snap max-h-[420px] overflow-y-auto overflow-x-hidden p-1.5">
            {!items ? Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton m-1.5 h-12 rounded-[10px]" />)
              : !items.length ? <p className="px-3 py-8 text-center text-[13.5px] text-muted">Nothing yet. Your agent will let you know when something needs you.</p>
              : CATS.map(([cat, label]) => { const list = items.filter((n) => (n.category ?? "activity") === cat); return list.length ? <div key={cat}><p className="px-3 pb-1 pt-3 text-[12.5px] font-bold text-ink-2">{label}</p>{list.map((n) => (
                <Link key={n.id} href={n.link ?? "/home"} onClick={() => setOpen(false)} className={cn("flex gap-3 rounded-[10px] px-3 py-2.5 hover:bg-surface", !n.read_at && "bg-surface/60")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.priority === "action" ? "bg-ask" : n.priority === "important" ? "bg-bid" : "bg-line-2", n.read_at && "opacity-30")} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold leading-snug">{n.title}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-muted">{n.body}</span>}
                    <span className="mt-1 block text-[11.5px] text-faint">{timeAgo(n.created_at)}</span>
                  </span>
                </Link>
              ))}</div> : null; })}
          </div>
          <Link href="/settings?tab=notifications" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-3 text-[13px] font-semibold text-ink-2 hover:text-ink">Notification settings</Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
