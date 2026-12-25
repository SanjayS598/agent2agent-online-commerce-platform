"use client";
import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MapPin, X } from "lucide-react";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";

/** A ZIP or town, with suggestions. `value` is a place we know; null means the member's own location. */
export function PlaceInput({ value, onPick, home, label = "Location", className }: { value: string | null; onPick: (place: string | null) => void; home?: string | null; label?: string; className?: string }) {
  const id = useId(), box = useRef<HTMLDivElement>(null), asked = useRef(0);
  const [text, setText] = useState(value ?? ""), [open, setOpen] = useState(false), [at, setAt] = useState(0), [unknown, setUnknown] = useState(false);
  const [found, setFound] = useState<{ q: string; places: string[] }>({ q: "", places: [] });
  const [shown, setShown] = useState(value);
  if (shown !== value) { setShown(value); setText(value ?? ""); }
  const q = text.trim(), ready = q.length >= 2 && q !== value;
  const ask = async (s: string) => { const n = ++asked.current, r = await api<{ places: string[] }>(`/api/places?q=${encodeURIComponent(s)}`, { quiet: true }).catch(() => ({ places: [] as string[] })); if (n === asked.current) { setFound({ q: s, places: r.places }); setAt(0); } return r.places; };
  useEffect(() => { if (!ready || !open) return; const t = setTimeout(() => void ask(q), 140); return () => clearTimeout(t); }, [q, ready, open]);
  const list = open && ready ? found.places : [];
  const pick = (p: string | null) => { asked.current++; setText(p ?? ""); setOpen(false); setUnknown(false); if (p !== value) onPick(p); };
  async function enter() {
    if (!q) return pick(null);
    if (q === value) return setOpen(false);
    const p = found.q === q ? found.places[at] : (await ask(q))[0];
    if (p) pick(p); else setUnknown(true);
  }
  return (
    <div ref={box} className={cn("relative", className)} onBlur={(e) => { if (box.current?.contains(e.relatedTarget as Node)) return; setOpen(false); if (!q && value) pick(null); }}>
      <MapPin aria-hidden className={cn("pointer-events-none absolute left-4 top-7 size-[18px] -translate-y-1/2 transition-colors", value ? "text-bid" : "text-faint")} strokeWidth={2.6} />
      <input value={text} role="combobox" aria-label={label} aria-expanded={list.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={list.length ? `${id}-${at}` : undefined} aria-invalid={unknown} aria-describedby={unknown ? `${id}-err` : undefined}
        autoComplete="off" maxLength={80} placeholder={home ? `Near ${home}` : "ZIP or city"} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); setUnknown(false); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); void enter(); }
          else if (e.key === "Escape") { setOpen(false); setText(value ?? ""); setUnknown(false); }
          else if (list.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length); }
        }}
        className="h-14 w-full rounded-[16px] border-2 border-line-2 bg-paper pl-11 pr-11 text-[15px] font-semibold transition-shadow placeholder:font-normal placeholder:text-ink-2 focus:border-ink focus:shadow-[-6px_0_0_-1px_var(--color-bid),6px_0_0_-1px_var(--color-ask)] focus:outline-none" />
      {text && <button type="button" aria-label="Clear location" onClick={() => pick(null)} className="absolute right-2 top-2 grid size-10 place-items-center rounded-[12px] text-ink-2 hover:bg-surface hover:text-ink"><X className="size-4" strokeWidth={2.6} /></button>}
      <AnimatePresence>
        {list.length > 0 && (
          <motion.ul id={`${id}-list`} role="listbox" aria-label="Places" initial={{ opacity: 0, y: -8, scaleY: 0.9 }} animate={{ opacity: 1, y: 0, scaleY: 1 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }} transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className="absolute inset-x-0 top-[62px] z-30 origin-top overflow-hidden rounded-[16px] border-2 border-ink bg-paper p-1.5">
            {list.map((p, i) => (
              <li key={p} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); pick(p); }} className="relative cursor-pointer rounded-[10px] px-3 py-2.5 text-[15px] font-semibold">
                {i === at && <motion.span layoutId={`${id}-at`} className="absolute inset-0 rounded-[10px] bg-surface" transition={{ type: "spring", bounce: 0.25, duration: 0.35 }} />}
                <span className="relative">{p}</span>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
      {unknown && <p id={`${id}-err`} role="alert" className="mt-1.5 text-[13.5px] font-semibold text-bad">We don&apos;t know that place. Try a ZIP, or a city and state.</p>}
    </div>
  );
}
