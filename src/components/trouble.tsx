import { cn } from "@/lib/cn";
import { Swell } from "./swell";

/** The error-page picture. "404": a blue 4 and a red 4 run in and knock the 0. "broken": the two strokes of our mark miss each other. */
export function Trouble({ kind, title, body, inApp, children }: { kind: "404" | "broken"; title: string; body: string; inApp?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("overflow-x-clip", !inApp && "min-h-dvh")}><div className={cn("flex flex-col justify-center", inApp ? "py-10" : "mx-auto min-h-dvh max-w-[1100px] px-5 py-14 sm:px-8")}>
      {kind === "404"
        ? <div aria-hidden className="display flex select-none text-[34vw] leading-[.9] sm:text-[min(30vw,300px)]"><span className="crash-l text-bid">4</span><span className="crash-0">0</span><span className="crash-r text-ask">4</span></div>
        : <svg aria-hidden viewBox="0 0 64 40" className="h-[min(42vw,260px)] self-start overflow-visible" fill="none" strokeWidth="7" strokeLinecap="round"><path className="miss-l stroke-bid" d="M8 35 24 5" /><path className="miss-r stroke-ask" d="M56 35 40 5" /><circle className="miss-dot fill-ink" cx="32" cy="35" r="4.4" /></svg>}
      <h1 className={cn("display mt-8", inApp ? "text-[38px] sm:text-[56px]" : "text-[42px] sm:text-[72px]")}><Swell text={title} /></h1>
      <p className="mt-4 max-w-[52ch] text-[18px] leading-relaxed text-ink-2">{body}</p>
      <div className="mt-8 flex flex-wrap items-center gap-3">{children}</div>
    </div></div>
  );
}
