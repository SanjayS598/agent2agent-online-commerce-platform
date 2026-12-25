"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { PlaceInput } from "./place-input";

/** Picking a place without a distance means "around there". */
const AROUND = "30";
const MILES = ["5", "15", "30", "50", "100"];
const picker = "h-14 w-full chevron appearance-none rounded-[16px] border-2 border-line-2 bg-paper pl-4 pr-9 text-[15px] font-semibold";

export function MarketFilters({ categories, home, near }: { categories: { slug: string; name: string }[]; home: string | null; near: string | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const set = (changes: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    // Whatever is typed counts, and a new search starts on Amidly again.
    for (const [k, v] of Object.entries({ q: q.trim() || null, outside: null, ...changes, view: "products" })) if (v) n.set(k, v); else n.delete(k);
    router.push(`/marketplace?${n.toString()}`);
  };
  const cat = sp.get("category"), miles = sp.get("miles") ?? "";
  const chip = (on: boolean) => cn("h-10 shrink-0 rounded-full px-4 text-[14px] font-bold transition-[background,color,border-radius,scale] duration-300 active:scale-90", on ? "rounded-[10px] bg-ink text-white" : "bg-surface text-ink-2 hover:bg-line");
  return (
    <div className="mb-6 space-y-3">
      <form onSubmit={(e) => { e.preventDefault(); set({}); }} className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1fr)_250px_auto_auto]">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="MacBook Air M3, Aeron chair, PS5…" aria-label="Search" maxLength={120} enterKeyHint="search"
          className="col-span-2 h-14 min-w-0 rounded-[16px] border-2 border-line-2 px-5 text-[17px] font-semibold placeholder:font-normal transition-shadow focus:shadow-[-6px_0_0_-1px_var(--color-bid),6px_0_0_-1px_var(--color-ask)] placeholder:text-faint focus:border-ink focus:outline-none lg:col-span-1" />
        <PlaceInput value={near} home={home} onPick={(p) => set({ near: p, miles: p ? miles || AROUND : miles || null })} className="col-span-2 lg:col-span-1" />
        <select aria-label="Distance" value={miles} onChange={(e) => set({ miles: e.target.value || null })} className={picker}>
          <option value="">Any distance</option>{MILES.map((v) => <option key={v} value={v}>Within {v} mi</option>)}
        </select>
        <select aria-label="Maximum price" value={sp.get("max") ?? ""} onChange={(e) => set({ max: e.target.value || null })} className={picker}>
          <option value="">Any price</option>{[100, 250, 500, 1000, 2000].map((v) => <option key={v} value={v}>Under ${v}</option>)}
        </select>
      </form>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button onClick={() => set({ category: null })} className={chip(!cat)}>Everything</button>
        {categories.map((c) => <button key={c.slug} onClick={() => set({ category: c.slug })} className={chip(cat === c.slug)}>{c.name}</button>)}
      </div>
    </div>
  );
}
