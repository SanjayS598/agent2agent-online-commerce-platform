"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { POLICIES } from "@/lib/routes";
import { cn } from "@/lib/cn";

export function PolicyNav() {
  const path = usePathname(), nav = useRef<HTMLElement>(null);
  useEffect(() => { const n = nav.current, on = n?.querySelector<HTMLElement>("[aria-current]"); if (n && on) n.scrollLeft = on.offsetLeft - (n.clientWidth - on.offsetWidth) / 2; }, [path]);
  return (
    <nav ref={nav} aria-label="Policies" className="relative -mx-5 flex gap-1 overflow-x-auto px-5 [scrollbar-width:none] lg:sticky lg:top-10 lg:mx-0 lg:flex-col lg:self-start lg:px-0">
      {POLICIES.map((p) => { const on = path === p.href; return (
        <Link key={p.href} href={p.href} aria-current={on ? "page" : undefined} className={cn("relative shrink-0 whitespace-nowrap rounded-[12px] px-4 py-2.5 text-[15px] font-bold transition-colors", on ? "text-white" : "text-ink-2 hover:text-ink")}>
          {on && <motion.span layoutId="policy" className="absolute inset-0 overflow-hidden rounded-[12px] bg-ink" transition={{ type: "spring", bounce: 0.25, duration: 0.5 }}><span className="absolute inset-y-0 left-0 w-[6px] bg-bid" /><span className="absolute inset-y-0 right-0 w-[6px] bg-ask" /></motion.span>}
          <span className="relative">{p.label}</span>
        </Link>); })}
    </nav>
  );
}
