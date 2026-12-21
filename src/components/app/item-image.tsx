import { cn } from "@/lib/cn";

/** Product photo, or a typographic placeholder built from the item's name when there isn't one. */
export function ItemImage({ src, title, className, imgClassName }: { src: string | null | undefined; title: string; className?: string; imgClassName?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" className={cn("size-full object-cover", imgClassName)} />;
  }
  const words = title.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const mono = (words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "");
  return (
    <div className={cn("grid size-full place-items-center bg-surface", className)} aria-hidden>
      <span className="display select-none text-[clamp(18px,28%,64px)] uppercase text-line-2">{mono}</span>
    </div>
  );
}
