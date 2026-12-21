"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { ArrowLeftRight, Boxes, Gauge, Handshake, House, Receipt, Settings, ShieldHalf, Store, Target, Wallet } from "lucide-react";
import { cn } from "@/lib/cn";
import { AgentMark } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";

const NAV = [
  { href: "/home", label: "Home", icon: House, count: "approvals" as const },
  { href: "/marketplace", label: "Marketplace", icon: Store },
  { href: "/inventory", label: "Inventory", icon: Boxes },
  { href: "/missions", label: "Missions", icon: Target },
  { href: "/negotiations", label: "Negotiations", icon: Handshake, count: "negotiations" as const, live: true },
  { href: "/transactions", label: "Transactions", icon: Receipt },
  { href: "/wallet", label: "Wallet", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
];
type Counts = { approvals: number; negotiations: number };
const MODE = { scout: "Scout", negotiate: "Negotiate", autonomous: "Autonomous" } as Record<string, string>;

export function Sidebar({ counts, isStaff, agent }: { counts: Counts; isStaff: boolean; agent: { name: string; handle: string; status: string; mode: string } }) {
  const path = usePathname();
  const items = isStaff ? [...NAV, { href: "/admin", label: "Admin", icon: ShieldHalf }] : NAV;
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-line bg-paper px-3 py-5 lg:flex">
      <div className="px-3"><Wordmark href="/home" /></div>
      <nav className="mt-8 flex flex-col gap-0.5" aria-label="Main">
        {items.map((it) => {
          const on = path === it.href || path.startsWith(it.href + "/");
          const c = "count" in it && it.count ? counts[it.count] : 0;
          return (
            <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined} data-tour={`nav-${it.href.slice(1)}`}
              className={cn("relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium transition-colors", on ? "text-ink" : "text-muted hover:bg-surface hover:text-ink")}>
              {on && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-[10px] bg-surface" transition={{ type: "spring", bounce: 0.12, duration: 0.4 }} />}
              <it.icon className="relative size-[18px]" strokeWidth={on ? 2.1 : 1.75} />
              <span className="relative flex-1">{it.label}</span>
              {c > 0 && <span className={cn("num relative flex h-5 min-w-5 items-center justify-center gap-1 rounded-full px-1.5 text-[11.5px] font-semibold", it.href === "/home" ? "bg-ink text-white" : "bg-bid-soft text-bid")}>{"live" in it && <span className="live-dot size-1.5 rounded-full bg-bid" />}{c}</span>}
            </Link>
          );
        })}
      </nav>
      <Link href="/settings?tab=agent" className="mt-auto flex items-center gap-3 rounded-[14px] border border-line p-3 transition-colors hover:border-line-2">
        <AgentMark handle={agent.handle} size={34} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold">{agent.name}</p>
          <p className="flex items-center gap-1.5 text-[12px] text-muted">
            <span className={cn("size-1.5 rounded-full", agent.status === "active" ? "live-dot bg-good" : "bg-warn")} />
            {agent.status === "active" ? `${MODE[agent.mode]} mode` : agent.status === "paused" ? "Paused" : "Suspended"}
          </p>
        </div>
        <Gauge className="size-4 text-faint" />
      </Link>
    </aside>
  );
}

export function MobileNav({ counts }: { counts: Counts }) {
  const path = usePathname();
  const items = [NAV[0], NAV[1], NAV[4], NAV[5], { href: "/more", label: "More", icon: ArrowLeftRight }];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Main">
      {items.map((it) => {
        const on = path === it.href || path.startsWith(it.href + "/");
        const c = "count" in it && it.count ? counts[it.count as keyof Counts] : 0;
        return (
          <Link key={it.href} href={it.href} className={cn("relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium", on ? "text-ink" : "text-muted")}>
            <it.icon className="size-5" strokeWidth={on ? 2.1 : 1.75} />
            {it.label}
            {c > 0 && <span className="num absolute right-[calc(50%-18px)] top-1.5 rounded-full bg-ink px-1.5 text-[10px] font-semibold text-white">{c}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
