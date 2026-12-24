"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, ImagePlus, Mic, MicOff, X } from "lucide-react";
import { toast } from "sonner";
import { api, usd } from "@/lib/client/api";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AgentMark, Chip } from "@/components/ui";
import { cn } from "@/lib/cn";

type Card =
  | { type: "listing"; listingId: string; title: string; priceCents: number; condition: string; image?: string | null; note: string }
  | { type: "mission"; missionId: string; title: string; kind: string; budgetCents?: number | null; note: string }
  | { type: "estimate"; title: string; cents: number | null; lowCents: number | null; highCents: number | null; confidence: string; sampleSize: number }
  | { type: "upgrade"; sellTitle: string; sellCents: number | null; buyTitle: string; buyCents: number | null; maxNetCents: number; missionId: string }
  | { type: "suggestions"; items: string[] }
  | { type: "link"; title: string; note: string; href: string }
  | { type: "status"; rows: { label: string; value: string; href?: string }[] };
type Msg = { id: string; role: "user" | "agent"; content: string; attachments: { storagePath: string; mediaType: string }[]; cards: Card[]; created_at: string; pending?: boolean };
type Attachment = { storagePath: string; mediaType: string; preview: string };

const STARTERS = ["What can I sell right now?", "Find me a PS5 under $400 all-in", "What is my stuff worth?", "Upgrade my iPhone 15 to a 17, spend at most $250"];

export function ChatPanel({ agentName, agentHandle, compact = false, autoFocus = false, initial }: { agentName: string; agentHandle: string; compact?: boolean; autoFocus?: boolean; initial?: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [listening, setListening] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recog = useRef<{ stop: () => void } | null>(null);

  useEffect(() => { api<{ messages: Msg[] }>("/api/chat", { quiet: true }).then((r) => setMessages(r.messages)).catch(() => setMessages([])); }, []);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [messages?.length, sending]);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  const send = useCallback(async (raw?: string) => {
    const body = (raw ?? text).trim();
    if ((!body && !atts.length) || sending || uploading) return;
    const optimistic: Msg = { id: `tmp-${Date.now()}`, role: "user", content: body, attachments: atts.map(({ storagePath, mediaType }) => ({ storagePath, mediaType })), cards: [], created_at: new Date().toISOString(), pending: true };
    setMessages((m) => [...(m ?? []), optimistic]);
    setText(""); setAtts([]); setSending(true);
    try {
      const r = await api<{ reply: { id: string; content: string; cards: Card[] } }>("/api/chat", { body: { text: body, attachments: optimistic.attachments } });
      setMessages((m) => [...(m ?? []).map((x) => (x.id === optimistic.id ? { ...x, pending: false } : x)), { id: r.reply.id, role: "agent", content: r.reply.content, cards: r.reply.cards, attachments: [], created_at: new Date().toISOString() }]);
      router.refresh();
    } catch {
      setMessages((m) => (m ?? []).filter((x) => x.id !== optimistic.id));
      setText(body);
    } finally { setSending(false); }
  }, [text, atts, sending, uploading, router]);

  // Said from somewhere else, such as the box on Home: send it once the history is in.
  const said = useRef(false);
  useEffect(() => { if (initial && messages && !said.current) { said.current = true; void send(initial); } }, [initial, messages, send]);

  async function attach(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files).slice(0, 8 - atts.length)) {
      if (f.size > 15 * 1024 * 1024) { toast.error(`${f.name} is over 15 MB`); continue; }
      setUploading((n) => n + 1);
      try {
        const { path, token } = await api<{ path: string; token: string }>("/api/uploads", { body: { contentType: f.type, size: f.size } });
        const { error } = await supabaseBrowser().storage.from("media").uploadToSignedUrl(path, token, f, { contentType: f.type });
        if (error) throw error;
        setAtts((a) => [...a, { storagePath: path, mediaType: f.type, preview: URL.createObjectURL(f) }]);
      } catch (e) { if (!(e instanceof Error && e.name === "ApiError")) toast.error("Upload failed. Try again."); }
      finally { setUploading((n) => n - 1); }
    }
  }

  function toggleVoice() {
    if (listening) { recog.current?.stop(); return; }
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) { toast.error("Voice input isn't supported in this browser."); return; }
    const r = new Ctor();
    r.lang = "en-US"; r.interimResults = true; r.continuous = false;
    const base = text ? text + " " : "";
    r.onresult = (e) => { let t = ""; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; setText(base + t); };
    r.onend = () => { setListening(false); recog.current = null; input.current?.focus(); };
    r.onerror = () => setListening(false);
    recog.current = r; r.start(); setListening(true);
  }

  const empty = messages && messages.length === 0;
  return (
    <div className={cn("flex min-h-0 flex-col", compact ? "h-full" : "h-[560px]")}>
      <div ref={scroller} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-1 py-2" aria-live="polite">
        {!messages && <div className="space-y-3">{[60, 80, 45].map((w) => <div key={w} className="skeleton h-10 rounded-[14px]" style={{ width: `${w}%` }} />)}</div>}
        {empty && (
          <div className="flex h-full flex-col justify-end gap-4 pb-2">
            <div className="flex items-center gap-3"><AgentMark handle={agentHandle} size={36} /><p className="text-[15px] leading-snug text-ink-2">I&apos;m {agentName}. Tell me what to find, or ask what your things are worth. You write your own listings; I do the selling.</p></div>
          </div>
        )}
        <AnimatePresence initial={false}>
          {messages?.map((m) => (
            <motion.div key={m.id} layout="position" initial={{ opacity: 0, x: m.role === "user" ? 60 : -60, scaleX: 0.8 }} animate={{ opacity: 1, x: 0, scaleX: 1 }} transition={{ type: "spring", bounce: 0.3, duration: 0.5 }}
              className={cn("flex gap-2.5", m.role === "user" && "justify-end")}>
              {m.role === "agent" && <AgentMark handle={agentHandle} size={26} className="mt-0.5" />}
              <div className={cn("min-w-0 max-w-[86%] space-y-2", m.role === "user" && "items-end")}>
                {m.attachments.length > 0 && (
                  <div className={cn("flex flex-wrap gap-1.5", m.role === "user" && "justify-end")}>
                    {m.attachments.map((a) => a.mediaType.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={a.storagePath} src={`/api/media/${a.storagePath}`} alt="Attached photo" className="size-20 rounded-[12px] border border-line object-cover" />
                    ) : <span key={a.storagePath} className="rounded-[10px] bg-surface px-2 py-1 text-[12px]">Video</span>)}
                  </div>
                )}
                {m.content && (
                  <div className={cn("whitespace-pre-wrap rounded-[18px] px-4 py-2.5 text-[14.5px] font-medium leading-relaxed", m.role === "user" ? "rounded-br-[5px] bg-ink text-white" : "rounded-bl-[5px] bg-surface text-ink", m.pending && "opacity-70")}>
                    <Rich text={m.content} />
                  </div>
                )}
                {m.cards.map((c, i) => <ChatCard key={i} card={c} onSuggest={(s) => send(s)} />)}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {sending && (
          <div className="flex items-center gap-2.5">
            <AgentMark handle={agentHandle} size={26} />
            <div className="flex gap-1 rounded-[16px] rounded-bl-[5px] bg-surface px-4 py-3.5">
              <span className="live-dot scale-150" />
            </div>
          </div>
        )}
      </div>

      {empty && <div className="flex flex-wrap gap-1.5 pb-3">{STARTERS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border-2 border-line px-3.5 py-1.5 text-[13.5px] font-semibold text-ink-2 transition-colors hover:border-ink hover:text-ink">{s}</button>)}</div>}

      <div className="rounded-[18px] border-2 border-line-2 bg-paper p-2 transition-[border,box-shadow] focus-within:border-ink focus-within:shadow-[-5px_0_0_-1px_var(--color-bid),5px_0_0_-1px_var(--color-ask)]">
        {(atts.length > 0 || uploading > 0) && (
          <div className="flex flex-wrap gap-2 px-1 pb-2 pt-1">
            {atts.map((a) => (
              <div key={a.storagePath} className="group relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a.mediaType.startsWith("image/") ? <img src={a.preview} alt="" className="size-14 rounded-[10px] object-cover" /> : <div className="grid size-14 place-items-center rounded-[10px] bg-surface text-[11px]">Video</div>}
                <button onClick={() => setAtts((x) => x.filter((y) => y !== a))} className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-ink text-white" aria-label="Remove attachment"><X className="size-3" /></button>
              </div>
            ))}
            {uploading > 0 && <div className="grid size-14 place-items-center rounded-[10px] bg-surface"><span className="live-dot" /></div>}
          </div>
        )}
        <div className="flex items-end gap-1">
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime" multiple hidden onChange={(e) => { attach(e.target.files); e.target.value = ""; }} />
          <button onClick={() => fileRef.current?.click()} className="grid size-9 shrink-0 place-items-center rounded-[10px] text-muted hover:bg-surface hover:text-ink" aria-label="Attach photos"><ImagePlus className="size-[18px]" /></button>
          <textarea ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? "Listening…" : `Message ${agentName}`} aria-label={`Message ${agentName}`}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1 py-2 text-[14.5px] leading-snug placeholder:text-faint focus:outline-none" style={{ fieldSizing: "content" } as React.CSSProperties} />
          <button onClick={toggleVoice} className={cn("grid size-9 shrink-0 place-items-center rounded-[10px]", listening ? "bg-ask-soft text-ask" : "text-muted hover:bg-surface hover:text-ink")} aria-label={listening ? "Stop voice input" : "Voice input"}>{listening ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}</button>
          <button onClick={() => send()} disabled={sending || uploading > 0 || (!text.trim() && !atts.length)} className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ink text-white transition-opacity disabled:opacity-25" aria-label="Send"><ArrowUp className="size-[18px]" /></button>
        </div>
      </div>
    </div>
  );
}

interface SpeechRec { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void }

/** Minimal formatting: **bold** only — agent text is otherwise rendered as plain text (no HTML injection). */
function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((p, i) => p.startsWith("**") && p.endsWith("**") ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>)}</>;
}

const CONF: Record<string, "good" | "bid" | "warn" | "neutral"> = { high: "good", medium: "bid", low: "warn", none: "neutral" };

function ChatCard({ card, onSuggest }: { card: Card; onSuggest: (s: string) => void }) {
  const shell = "block lock rounded-[16px] border-2 border-line bg-paper p-4 transition-colors hover:border-ink";
  switch (card.type) {
    case "listing": return (
      <Link href={`/marketplace/${card.listingId}`} className={cn(shell, "flex gap-3")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {card.image ? <img src={card.image} alt="" className="size-14 shrink-0 rounded-[10px] object-cover" /> : <div className="size-14 shrink-0 rounded-[10px] bg-surface" />}
        <div className="min-w-0"><p className="truncate text-[14px] font-semibold">{card.title}</p><p className="num text-[14px]">{usd(card.priceCents)} <span className="text-[12.5px] text-muted">{card.condition.replace("_", " ")}</span></p><p className="mt-0.5 text-[12.5px] leading-snug text-muted">{card.note}</p></div>
      </Link>);
    case "mission": return (
      <Link href={`/missions/${card.missionId}`} className={shell}>
        <div className="flex items-center justify-between gap-3"><p className="text-[14px] font-semibold">{card.title}</p><Chip tone="bid" live>{card.kind}</Chip></div>
        {card.budgetCents != null && <p className="num mt-1 text-[13px] text-ink-2">Up to {usd(card.budgetCents)} all-in</p>}
        <p className="mt-1 text-[12.5px] leading-snug text-muted">{card.note}</p>
      </Link>);
    case "estimate": return (
      <div className={shell}>
        <div className="flex items-center justify-between gap-3"><p className="text-[13px] text-muted">{card.title}</p><Chip tone={CONF[card.confidence] ?? "neutral"}>{card.confidence === "none" ? "No data" : `${card.confidence} confidence`}</Chip></div>
        <p className="display num mt-2 text-[28px]">{card.cents != null ? usd(card.cents) : "Not enough data"}</p>
        {card.lowCents != null && <p className="num mt-1 text-[12.5px] text-muted">Range {usd(card.lowCents)}–{usd(card.highCents)} from {card.sampleSize} sale{card.sampleSize === 1 ? "" : "s"}</p>}
      </div>);
    case "upgrade": return (
      <Link href={`/missions/${card.missionId}`} className={shell}>
        <div className="grid grid-cols-2 gap-3 text-[13px]">
          <div><p className="text-muted">Sell</p><p className="font-semibold">{card.sellTitle}</p><p className="num text-good">{card.sellCents ? `+${usd(card.sellCents)}` : "estimating"}</p></div>
          <div><p className="text-muted">Buy</p><p className="font-semibold">{card.buyTitle}</p><p className="num text-ask">{card.buyCents ? `−${usd(card.buyCents)}` : "estimating"}</p></div>
        </div>
        <p className="num mt-2 border-t border-line pt-2 text-[12.5px] text-muted">Net cost capped at {usd(card.maxNetCents)}</p>
      </Link>);
    case "link": return (
      <Link href={card.href} className={cn(shell, "group")}>
        <p className="text-[15px] font-bold"><span className="meet-line">{card.title}</span></p>
        <p className="mt-1.5 text-[13px] leading-snug text-ink-2">{card.note}</p>
      </Link>);
    case "suggestions": return <div className="flex flex-wrap gap-1.5">{card.items.map((s) => <button key={s} onClick={() => onSuggest(s)} className="rounded-full border-2 border-line px-3.5 py-1.5 text-[13.5px] font-semibold text-ink-2 hover:border-ink hover:text-ink">{s}</button>)}</div>;
    case "status": return (
      <div className={cn(shell, "divide-y divide-line p-0")}>
        {card.rows.map((r) => {
          const inner = <><span className="text-muted">{r.label}</span><span className="num font-medium">{r.value}</span></>;
          return r.href ? <Link key={r.label} href={r.href} className="flex justify-between gap-4 px-3.5 py-2.5 text-[13.5px] hover:bg-surface">{inner}</Link> : <div key={r.label} className="flex justify-between gap-4 px-3.5 py-2.5 text-[13.5px]">{inner}</div>;
        })}
      </div>);
  }
}
