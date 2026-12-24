export function Code({ children, title }: { children: string; title?: string }) {
  return (
    <div className="overflow-hidden rounded-[14px] bg-ink text-white">
      {title && <div className="border-b border-white/10 px-4 py-2 text-[12px] text-white/50">{title}</div>}
      <pre className="overflow-x-auto px-4 py-3.5 text-[13px] leading-relaxed text-white/90"><code style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{children}</code></pre>
    </div>
  );
}
