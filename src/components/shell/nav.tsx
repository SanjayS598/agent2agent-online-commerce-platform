"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { Bot, Boxes, Handshake, Heart, House, Menu, Share2, Receipt, Settings, ShieldHalf, Store, Tag, Target, Wallet, Zap } from "lucide-react";
import { cn } from "@/lib/cn";
import { AgentMark } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";

type Counts = { approvals: number; negotiations: number };
type Item = { href: string; label: string; icon: typeof House; count?: keyof Counts };
const MAIN: Item[] = [
  { href: "/home", label: "Home", icon: House, count: "approvals" },
  { href: "/marketplace", label: "Market", icon: Store },
  { href: "/missions", label: "Missions", icon: Target },
  { href: "/inventory", label: "Inventory", icon: Boxes },
  { href: "/wallet", label: "Wallet", icon: Wallet },
  { href: "/settings?tab=agent", label: "Agent settings", icon: Bot },
];
const MORE: Item[] = [
  { href: "/listings", label: "My listings", icon: Tag },
  { href: "/negotiations", label: "Negotiations", icon: Handshake, count: "negotiations" },
  { href: "/transactions", label: "Transactions", icon: Receipt },
  { href: "/wishlist", label: "Wishlist", icon: Heart },
  { href: "/connections", label: "Marketplaces", icon: Share2 },
  { href: "/settings?tab=profile", label: "Settings", icon: Settings },
];
/** The settings tabs that are about the agent rather than the account. */
const AGENT_TABS = ["agent", "permissions", "memory", "ai"];
const MODE = { scout: "Scout", negotiate: "Negotiate", autonomous: "Autonomous" } as Record<string, string>;
const spring = { type: "spring" as const, stiffness: 380, damping: 28 };

export function Sidebar({ counts, isStaff, agent, pro, trialDays }: { trialDays: number; counts: Counts; isStaff: boolean; pro: boolean; agent: { name: string; handle: string; status: string; mode: string } }) {
  const path = usePathname(), tab = useSearchParams().get("tab") ?? "agent";
  const more = [...MORE, ...(pro ? [] : [{ href: "/pro", label: trialDays ? `Pro trial, ${trialDays} day${trialDays === 1 ? "" : "s"} left` : "Get Pro", icon: Zap }]), ...(isStaff ? [{ href: "/admin", label: "Admin", icon: ShieldHalf }] : [])];
  const row = (it: Item, big: boolean) => {
    const on = it.href.startsWith("/settings") ? path === "/settings" && AGENT_TABS.includes(tab) === it.href.endsWith("=agent") : path === it.href || path.startsWith(it.href + "/");
    const c = it.count ? counts[it.count] : 0;
    return (
      <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined} data-tour={`nav-${it.href.endsWith("=agent") ? "agent" : it.href.slice(1).split("?")[0]}`}
        className={cn("group relative flex items-center gap-3 rounded-[12px] px-3", big ? "h-11 text-[16px]" : "h-9 text-[14px]", on ? "font-bold text-white" : big ? "font-bold text-ink" : "font-semibold text-ink-2 hover:text-ink")}>
        {on && <motion.span layoutId="nav-active" className="absolute inset-0 overflow-hidden rounded-[12px] bg-ink" transition={spring}><span className="absolute inset-y-0 left-0 w-1.5 bg-bid" /><span className="absolute inset-y-0 right-0 w-1.5 bg-ask" /></motion.span>}
        <it.icon className={cn("lean relative", big ? "size-5" : "size-4")} strokeWidth={2.4} />
        <span className="thicken relative flex-1">{it.label}</span>
        {c > 0 && <motion.span key={c} initial={{ scale: 1.7 }} animate={{ scale: 1 }} transition={spring} className={cn("num relative grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[12.5px] font-bold", it.count === "approvals" ? "bg-ask text-white" : on ? "bg-white text-ink" : "bg-bid-soft text-bid")}>{c}</motion.span>}
      </Link>
    );
  };
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col overflow-y-auto border-r border-line bg-paper px-3 pb-4 pt-4 lg:flex">
      <div className="px-3"><Wordmark href="/home" /></div>
      <nav className="mt-6 flex flex-col gap-0.5" aria-label="Main">{MAIN.map((i) => row(i, true))}</nav>
      <nav className="mb-6 mt-4 flex flex-col gap-0.5 border-t border-line pt-4" aria-label="More">{more.map((i) => row(i, false))}</nav>
      <Link href="/settings?tab=agent" className="group mt-auto flex items-center gap-3 rounded-[12px] border border-line p-3 hover:border-line-2">
        <span className="lean"><AgentMark handle={agent.handle} size={38} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-bold">{agent.name}</span>
          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
            {agent.status === "active" ? <span className="live-dot" /> : <span className="size-2 rounded-full bg-warn" />}
            {agent.status === "active" ? `${MODE[agent.mode]} mode` : agent.status === "paused" ? "Paused" : "Suspended"}
          </span>
        </span>
      </Link>
    </aside>
  );
}

export function MobileNav({ counts }: { counts: Counts }) {
  const path = usePathname();
  const items: Item[] = [MAIN[0], MAIN[1], MAIN[2], MAIN[3], { href: "/more", label: "More", icon: Menu }];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex bg-paper px-1.5 pb-[calc(env(safe-area-inset-bottom)+6px)] pt-1.5 shadow-[0_-1px_0_var(--color-line),0_-12px_32px_-16px_rgba(0,0,0,.18)] lg:hidden" aria-label="Main">
      {items.map((it) => {
        const on = path === it.href || path.startsWith(it.href + "/");
        const c = it.count ? counts[it.count] : 0;
        return (
          <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined} className={cn("relative flex flex-1 flex-col items-center gap-1 rounded-[12px] py-2 text-[11.5px] font-bold", on ? "text-white" : "text-ink-2")}>
            {on && <motion.span layoutId="mnav-active" className="absolute inset-0 overflow-hidden rounded-[12px] bg-ink" transition={spring}><span className="absolute inset-x-0 bottom-0 flex h-1"><span className="flex-1 bg-bid" /><span className="flex-1 bg-ask" /></span></motion.span>}
            <motion.span className="relative" animate={{ rotate: on ? [0, -14, 8, 0] : 0 }} transition={{ duration: 0.45 }}><it.icon className="size-5" strokeWidth={2.3} /></motion.span>
            <span className="relative">{it.label}</span>
            {c > 0 && <span className="num absolute right-[calc(50%-20px)] top-1 rounded-full bg-ask px-1.5 text-[10.5px] font-bold text-white">{c}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
