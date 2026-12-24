"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";

export function MarketFilters({ categories }: { categories: { slug: string; name: string }[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(sp.toString());
    if (v) n.set(k, v); else n.delete(k);
    n.set("view", "products");
    router.push(`/marketplace?${n.toString()}`);
  };
  const cat = sp.get("category");
  return (
    <div className="mb-6 space-y-3">
      <form onSubmit={(e) => { e.preventDefault(); set("q", q.trim() || null); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="MacBook Air M3, Aeron chair, PS5…" aria-label="Search"
          className="h-14 min-w-0 flex-1 rounded-[16px] border-2 border-line-2 px-5 text-[17px] font-semibold placeholder:font-normal transition-shadow focus:shadow-[-6px_0_0_-1px_var(--color-bid),6px_0_0_-1px_var(--color-ask)] placeholder:text-faint focus:border-ink focus:outline-none" />
        <select aria-label="Maximum price" value={sp.get("max") ?? ""} onChange={(e) => set("max", e.target.value || null)} className="h-14 chevron appearance-none rounded-[16px] border-2 border-line-2 bg-paper pl-4 pr-9 text-[15px] font-semibold">
          <option value="">Any price</option>{[100, 250, 500, 1000, 2000].map((v) => <option key={v} value={v}>Under ${v}</option>)}
        </select>
        <select aria-label="Distance" value={sp.get("miles") ?? ""} onChange={(e) => set("miles", e.target.value || null)} className="hidden h-14 chevron appearance-none rounded-[16px] border-2 border-line-2 bg-paper pl-4 pr-9 text-[15px] font-semibold sm:block">
          <option value="">Any distance</option>{[5, 15, 30, 100].map((v) => <option key={v} value={v}>Within {v} mi</option>)}
        </select>
      </form>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button onClick={() => set("category", null)} className={cn("h-10 shrink-0 rounded-full px-4 text-[14px] font-bold transition-[background,color,border-radius,scale] duration-300 active:scale-90", !cat ? "rounded-[10px] bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line")}>Everything</button>
        {categories.map((c) => <button key={c.slug} onClick={() => set("category", c.slug)} className={cn("h-10 shrink-0 rounded-full px-4 text-[14px] font-bold transition-[background,color,border-radius,scale] duration-300 active:scale-90", cat === c.slug ? "rounded-[10px] bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line")}>{c.name}</button>)}
      </div>
    </div>
  );
}
