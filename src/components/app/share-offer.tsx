"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, Share2 } from "lucide-react";
import { Button } from "@/components/ui";

/** The answer to "is this available?": one link that turns whoever asked into a buyer your agent can deal with. */
export function ShareOffer({ id, base, title }: { id: string; base: string; title: string }) {
  const [done, setDone] = useState<string | null>(null), [canShare, setCanShare] = useState(false);
  // The address they're using is one that works. The configured one can be wrong on a test machine.
  const [origin, setOrigin] = useState(base.replace(/\/$/, "")), url = `${origin}/offer/${id}`;
  useEffect(() => { setCanShare(typeof navigator.share === "function"); setOrigin(location.origin); }, []);
  const reply = `Yes, it's still available. Make an offer here and you'll get an answer right away: ${url}`;
  async function copy(what: string, text: string) {
    try { await navigator.clipboard.writeText(text); setDone(what); setTimeout(() => setDone(null), 1800); } catch { toast.error("Your browser blocked copying. Select the link instead."); }
  }
  const icon = (k: string) => done === k ? <Check className="size-4" strokeWidth={3} /> : <Copy className="size-4" strokeWidth={2.4} />;
  return (
    <section className="lock rounded-[var(--radius-panel)] bg-bid p-5 text-white sm:p-6">
      <h2 className="wide text-[22px] font-bold leading-tight">Someone messaged you about it?</h2>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-white/90">Send them this link. They name a price, and your agent haggles with theirs. Your agent never goes under your minimum.</p>
      <p className="mt-4 select-all break-all rounded-[12px] bg-white/15 px-4 py-3 text-[14px] font-semibold">{url}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button className="bg-white text-ink hover:text-white" onClick={() => copy("reply", reply)}>{icon("reply")}{done === "reply" ? "Copied" : "Copy a reply"}</Button>
        <Button className="bg-white/15" onClick={() => copy("link", url)}>{icon("link")}{done === "link" ? "Copied" : "Copy link"}</Button>
        {canShare && <Button className="bg-white/15" onClick={() => void navigator.share({ title, url }).catch(() => {})}><Share2 className="size-4" strokeWidth={2.4} />Share</Button>}
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 px-3 text-[14.5px] font-semibold underline underline-offset-4">See the page<ExternalLink className="size-4" strokeWidth={2.4} /></a>
      </div>
      <p className="mt-4 text-[13.5px] text-white/85">Anyone with the link can see this listing. Keep the link out of eBay listings, because eBay doesn&apos;t allow links to other sites.</p>
    </section>
  );
}
