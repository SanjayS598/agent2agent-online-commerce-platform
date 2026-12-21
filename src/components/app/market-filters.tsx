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
          className="h-11 flex-1 rounded-[12px] border border-line-2 px-4 text-[15px] placeholder:text-faint focus:border-ink focus:outline-none" />
        <select aria-label="Maximum price" value={sp.get("max") ?? ""} onChange={(e) => set("max", e.target.value || null)} className="h-11 rounded-[12px] border border-line-2 bg-paper px-3 text-[14px]">
          <option value="">Any price</option>{[100, 250, 500, 1000, 2000].map((v) => <option key={v} value={v}>Under ${v}</option>)}
        </select>
        <select aria-label="Distance" value={sp.get("miles") ?? ""} onChange={(e) => set("miles", e.target.value || null)} className="hidden h-11 rounded-[12px] border border-line-2 bg-paper px-3 text-[14px] sm:block">
          <option value="">Any distance</option>{[5, 15, 30, 100].map((v) => <option key={v} value={v}>Within {v} mi</option>)}
        </select>
      </form>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button onClick={() => set("category", null)} className={cn("h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors", !cat ? "bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line")}>Everything</button>
        {categories.map((c) => <button key={c.slug} onClick={() => set("category", c.slug)} className={cn("h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors", cat === c.slug ? "bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line")}>{c.name}</button>)}
      </div>
    </div>
  );
}
