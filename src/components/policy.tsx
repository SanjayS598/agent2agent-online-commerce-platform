import { Swell } from "./swell";

export function Policy({ title, intro, updated = "December 24, 2026", children }: { title: string; intro: string; updated?: string | null; children: React.ReactNode }) {
  return (
    <article className="max-w-[68ch]">
      <h1 className="display text-[38px] sm:text-[56px]"><Swell text={title} /></h1>
      <p className="mt-5 text-[18px] font-medium leading-relaxed">{intro}</p>
      {updated && <p className="mt-3 text-[14px] text-ink-2">Last updated {updated}</p>}
      {children}
    </article>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-12"><h2 className="wide text-[21px] font-bold leading-tight">{title}</h2><div className="mt-3 space-y-4 text-[16px] leading-relaxed text-ink-2 [&_a]:font-bold [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-2 [&_b]:text-ink [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">{children}</div></section>;
}

/** How to reach us. The address comes from CONTACT_EMAIL, so it's never a made-up one. */
export function ContactLine() {
  const email = process.env.CONTACT_EMAIL;
  return email ? <>Email <a href={`mailto:${email}`}>{email}</a>.</> : <>See the <a href="/contact">contact page</a>.</>;
}
