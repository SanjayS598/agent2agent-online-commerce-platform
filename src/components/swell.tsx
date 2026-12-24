import { cn } from "@/lib/cn";

/** Headline text whose letters swell from thin to black, starting at both ends and meeting in the middle. CSS only. */
export function Swell({ text, className }: { text: string; className?: string }) {
  const n = [...text].length, mid = (n - 1) / 2, step = Math.min(26, 520 / Math.max(1, mid));
  let i = 0;
  const words = text.split(" ");
  return (
    <span className={cn("swell", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.map((w, wi) => {
          const letters = [...w].map((c) => { const at = i++; const d = Math.round((mid - Math.abs(at - mid)) * step); return <span key={at} data-c={c} className="swell-c" style={{ "--i": d, "--from": at <= mid ? "var(--color-bid)" : "var(--color-ask)" } as React.CSSProperties}>{c}</span>; });
          i++;
          return <span key={wi}><span className="swell-w">{letters}</span>{wi < words.length - 1 ? " " : ""}</span>;
        })}
      </span>
    </span>
  );
}
