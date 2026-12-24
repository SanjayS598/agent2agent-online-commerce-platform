"use client";
import * as React from "react";
import Link from "next/link";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Swell } from "@/components/swell";
import { Field as Strokes } from "@/components/field";
import { Seekers } from "@/components/motion";

// ── Button ────────────────────────────────────────────────────────────────
type Variant = "primary" | "secondary" | "ghost" | "danger" | "bid";
const VARIANTS: Record<Variant, string> = {
  primary: "meet bg-ink text-white disabled:bg-faint",
  secondary: "bg-paper text-ink border-2 border-line-2 hover:border-ink disabled:text-faint",
  ghost: "text-ink-2 hover:bg-surface hover:text-ink",
  danger: "bg-bad text-white hover:bg-[#820a19]",
  bid: "meet bg-bid text-white disabled:opacity-50",
};
const SIZES = { sm: "h-9 px-3.5 text-[13.5px] gap-1.5", md: "h-11 px-5 text-[14.5px] gap-2", lg: "h-14 px-7 text-[17px] gap-2.5" };

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: keyof typeof SIZES; loading?: boolean; href?: string }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "primary", size = "md", loading, className, children, href, disabled, ...rest }, ref) {
  const cls = cn("inline-flex select-none items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] font-semibold transition-[background,border,color,transform] duration-200 ease-[var(--ease-snap)] active:scale-x-[1.03] active:scale-y-[0.93] disabled:cursor-not-allowed disabled:active:scale-100", VARIANTS[variant], SIZES[size], className);
  if (href) return <Link href={href} className={cls}>{children}</Link>;
  return (
    <button ref={ref} className={cls} disabled={disabled || loading} {...rest}>
      {loading && <span className="live-dot text-current [--color-ask:currentColor] [--color-bid:currentColor]" aria-hidden />}
      {children}
    </button>
  );
});

// ── Form controls ────────────────────────────────────────────────────────
const control = "w-full rounded-[var(--radius-control)] border-2 border-line-2 bg-paper px-3 text-[15px] font-medium text-ink placeholder:font-normal placeholder:text-faint transition-[border,box-shadow] duration-200 hover:border-faint focus:border-ink focus:shadow-[-4px_0_0_-1px_var(--color-bid),4px_0_0_-1px_var(--color-ask)] focus:outline-none aria-[invalid=true]:border-bad";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(control, "h-11", className)} {...p} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(control, "min-h-24 py-2.5 leading-relaxed", className)} {...p} />;
});
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return <select ref={ref} className={cn(control, "chevron h-11 appearance-none pr-9", className)} {...p}>{children}</select>;
});

/** Dollar input that reads/writes integer cents. */
export function MoneyInput({ cents, onCents, className, ...p }: { cents: number | null; onCents: (c: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = React.useState(cents == null ? "" : String(cents / 100));
  React.useEffect(() => { const cur = text === "" ? null : Math.round(parseFloat(text) * 100); if (cur !== cents) setText(cents == null ? "" : String(cents / 100)); }, [cents]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={cn("relative", className)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-muted">$</span>
      <Input inputMode="decimal" className="num pl-7" value={text} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setText(v); onCents(v === "" ? null : Math.round(parseFloat(v) * 100)); }} {...p} />
    </div>
  );
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: React.ReactNode; error?: string; children: React.ReactNode; className?: string }) {
  const id = React.useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-[13.5px] font-semibold text-ink">{label}</label>
      {React.isValidElement(children) ? React.cloneElement(children as React.ReactElement<{ id?: string; "aria-invalid"?: boolean }>, { id, "aria-invalid": !!error }) : children}
      {error ? <p className="text-[12.5px] text-bad">{error}</p> : hint ? <p className="text-[12.5px] leading-snug text-muted">{hint}</p> : null}
    </div>
  );
}

export function Switch({ checked, onCheckedChange, label, description, disabled }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; description?: React.ReactNode; disabled?: boolean }) {
  const id = React.useId();
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-[14.5px] font-semibold">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{description}</span>}
      </label>
      <SwitchPrimitive.Root id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled}
        className="relative mt-0.5 group/sw h-7 w-12 shrink-0 rounded-full bg-line-2 transition-colors data-[state=checked]:bg-bid disabled:opacity-50">
        <SwitchPrimitive.Thumb className="block h-6 w-6 translate-x-0.5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,.25)] transition-[transform,width] duration-300 ease-[var(--ease-snap)] group-active/sw:w-8 data-[state=checked]:translate-x-[22px] group-active/sw:data-[state=checked]:translate-x-[14px]" />
      </SwitchPrimitive.Root>
    </div>
  );
}

/** Segmented control — for mutually exclusive choices that should all stay visible. */
export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; className?: string }) {
  const group = React.useId();
  return (
    <div role="radiogroup" className={cn("inline-flex max-w-full overflow-x-auto [scrollbar-width:none] rounded-[12px] bg-surface p-1", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn("relative shrink-0 whitespace-nowrap rounded-[9px] px-3.5 py-2 text-[13.5px] font-semibold transition-colors", value === o.value ? "text-white" : "text-muted hover:text-ink")}>
          {value === o.value && <motion.span layoutId={`seg-${group}`} className="absolute inset-0 rounded-[9px] bg-ink" transition={{ type: "spring", bounce: 0.3, duration: 0.5 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

// ── Display ──────────────────────────────────────────────────────────────
export function Panel({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[var(--radius-panel)] border border-line bg-paper", className)} {...p}>{children}</div>;
}

const TONES = {
  neutral: "bg-surface text-ink-2", bid: "bg-bid-soft text-bid", ask: "bg-ask-soft text-ask", good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", ink: "bg-ink text-white",
} as const;
export type Tone = keyof typeof TONES;
export function Chip({ tone = "neutral", children, className, live }: { tone?: Tone; children: React.ReactNode; className?: string; live?: boolean }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold", TONES[tone], className)}>
      {live && <span className="live-dot size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="lock flex flex-col items-start gap-4 rounded-[var(--radius-panel)] border border-line bg-surface px-6 py-8 sm:px-8">
      {icon ?? <Seekers />}
      <div>
        <p className="wide text-[19px] font-bold leading-tight">{title}</p>
        <p className="mt-2 max-w-[52ch] text-[14.5px] leading-relaxed text-muted">{body}</p>
      </div>
      {action}
    </div>
  );
}

/** An agent's icon: the Amidly mark in the agent's own colours, so every agent is recognisable at a glance. */
export function AgentMark({ handle, size = 32, className }: { handle: string; size?: number; className?: string }) {
  let h = 0; for (const c of handle) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = (h % 24) * 15;
  const hue2 = (hue + 120 + ((h >> 7) % 4) * 20) % 360;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={cn("shrink-0", className)} aria-hidden fill="none">
      <circle cx="16" cy="16" r="16" fill={`hsl(${hue} 90% 96%)`} />
      <g transform="translate(5.6 5.4) scale(.65)">
        <path d="M6.5 26.5 16 5.5" stroke={`hsl(${hue} 72% 46%)`} strokeWidth="4.6" strokeLinecap="round" />
        <path d="M25.5 26.5 16 5.5" stroke={`hsl(${hue2} 70% 50%)`} strokeWidth="4.6" strokeLinecap="round" />
        <circle cx="16" cy="19.6" r="2.9" fill="#111" />
      </g>
    </svg>
  );
}

/** A person's photo, or their initial on a soft colour when they haven't added one. */
export function UserAvatar({ name, src, size = 36, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  let h = 0; for (const c of name || "?") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = (h % 12) * 30 + 8;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className={cn("shrink-0 rounded-full bg-surface object-cover", className)} style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full font-semibold", className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: `hsl(${hue} 80% 94%)`, color: `hsl(${hue} 60% 32%)` }}>
      {(name || "?").trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Seeded() {
  return <span title="Sample listing" className="rounded-full border border-line px-1.5 py-px text-[10.5px] font-medium text-muted">demo</span>;
}

// ── Dialog / Sheet ───────────────────────────────────────────────────────
export function Dialog({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount>
              <motion.div
                className={cn("fixed left-1/2 top-1/2 z-50 max-h-[88dvh] w-[calc(100vw-24px)] overflow-y-auto rounded-[24px] bg-paper p-6 sm:p-7 shadow-[0_24px_80px_-20px_rgba(0,0,0,.35)] focus:outline-none", wide ? "max-w-[640px]" : "max-w-[460px]")}
                initial={{ opacity: 0, x: "-50%", y: "-50%", scaleX: 0.55, scaleY: 0.92 }} animate={{ opacity: 1, x: "-50%", y: "-50%", scaleX: 1, scaleY: 1 }} exit={{ opacity: 0, x: "-50%", y: "-50%", scaleX: 0.7, scaleY: 0.96, transition: { duration: 0.16 } }}
                transition={{ type: "spring", bounce: 0.28, duration: 0.5 }}>
                <div className="mb-5 flex items-start justify-between gap-4">
                  <div>
                    <DialogPrimitive.Title className="wide text-[23px] font-bold leading-tight">{title}</DialogPrimitive.Title>
                    {description ? <DialogPrimitive.Description className="mt-1 text-[14px] leading-relaxed text-muted">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
                  </div>
                  <DialogPrimitive.Close className="-mr-1 -mt-1 rounded-full p-1.5 text-muted hover:bg-surface hover:text-ink" aria-label="Close"><X className="size-4" /></DialogPrimitive.Close>
                </div>
                {children}
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}

// ── Page scaffolding ─────────────────────────────────────────────────────
export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="relative -mx-4 -mt-8 mb-8 px-4 pt-8 sm:-mx-8 sm:px-8">
      <Strokes strength={0.55} front={0.74} gap={26} className="[mask-image:linear-gradient(to_right,transparent_30%,#000_70%,#000_90%,transparent)]" />
      <div className="relative flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
      <div className="min-w-0" data-quiet>
        <h1 className="display text-[32px] sm:text-[40px]"><Swell text={title} /></h1>
        {description && <p className="mt-3 max-w-[66ch] text-[15px] leading-relaxed text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2" data-quiet>{actions}</div>}
      </div>
    </div>
  );
}

export function TabLinks({ tabs, active }: { tabs: { href: string; label: string; count?: number }[]; active: string }) {
  return (
    <nav className="mb-8 flex gap-1 overflow-x-auto overflow-y-hidden border-b-2 border-line [scrollbar-width:none]" aria-label="Sections">
      {tabs.map((t) => {
        const on = t.href === active;
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={cn("relative whitespace-nowrap thicken px-3.5 pb-3 pt-1 text-[15px] font-semibold", on ? "text-ink" : "text-muted hover:text-ink")}>
            {t.label}{t.count != null && <span className="num ml-1.5 text-faint">{t.count}</span>}
            {on && <motion.span layoutId="tab-underline" className="absolute inset-x-1 bottom-0 h-[4px] rounded-t-full" style={{ background: "linear-gradient(90deg,var(--color-bid) 50%,var(--color-ask) 50%)" }} transition={{ type: "spring", bounce: 0.3, duration: 0.55 }} />}
          </Link>
        );
      })}
    </nav>
  );
}

/** Section heading with an optional link. */
export function H2({ children, href, link, className }: { children: React.ReactNode; href?: string; link?: string; className?: string }) {
  return (
    <div className={cn("mb-4 flex items-end justify-between gap-4", className)}>
      <h2 className="wide text-[20px] font-bold leading-tight sm:text-[21px]">{children}</h2>
      {href && <Link href={href} className="shrink-0 text-[14px] font-semibold text-ink-2 hover:text-ink"><span className="meet-line">{link}</span></Link>}
    </div>
  );
}
