import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/supabase/admin";
import { emit, registerKicker } from "@/lib/domain/events";
import { log } from "@/lib/log";
import { serverEnv } from "@/lib/env";
import { HANDLERS } from "./handlers";

const WORKER_ID = `w_${process.pid}_${randomBytes(3).toString("hex")}`;

/** Process one batch of due events. Returns the number processed. */
export async function processBatch(limit = 10): Promise<number> {
  const { data, error } = await db().rpc("claim_events", { p_limit: limit, p_worker: WORKER_ID });
  if (error) { log.error("claim_events failed", { error: error.message }); return 0; }
  const events = (data ?? []) as { id: number; type: string; payload: Record<string, unknown>; attempts: number; max_attempts: number }[];
  await Promise.all(events.map(async (e) => {
    const handler = HANDLERS[e.type];
    const t0 = Date.now();
    try {
      if (handler) await handler(e.payload);
      await db().from("event_queue").update({ status: "done", finished_at: new Date().toISOString(), last_error: null }).eq("id", e.id);
      log.info("event", { type: e.type, id: e.id, ms: Date.now() - t0 });
    } catch (err) {
      const msg = (err as Error).message ?? String(err);
      const dead = e.attempts >= e.max_attempts;
      const backoff = Math.min(60_000, 1000 * 2 ** e.attempts);
      await db().from("event_queue").update({ status: dead ? "dead" : "pending", last_error: msg.slice(0, 500), run_at: new Date(Date.now() + backoff).toISOString(), locked_at: null, locked_by: null }).eq("id", e.id);
      log.error("event failed", { type: e.type, id: e.id, attempt: e.attempts, dead, error: msg });
    }
  }));
  return events.length;
}

let running = false;
let wake: (() => void) | null = null;

/** Long-running loop: drains the queue, sleeps until kicked or the poll interval elapses. */
export function startWorker(opts: { pollMs?: number; tickMs?: number } = {}) {
  if (running) return;
  running = true;
  if (!serverEnv.platformAi) log.warn("AI is off: neither OPENAI_API_KEY nor ANTHROPIC_API_KEY is set, so agents use built-in rules");
  const pollMs = opts.pollMs ?? 1000;
  registerKicker(() => wake?.());
  const loop = async () => {
    while (running) {
      let n = 0;
      try { n = await processBatch(10); } catch (e) { log.error("worker loop", { error: String(e) }); }
      if (n === 0) await new Promise<void>((r) => { const t = setTimeout(r, pollMs); wake = () => { clearTimeout(t); r(); }; });
    }
  };
  void loop();
  const tickMs = opts.tickMs ?? 30_000;
  setInterval(() => { void emit("system.tick", {}, { dedupeKey: `tick:${Math.floor(Date.now() / tickMs)}` }).catch(() => {}); }, tickMs);
  setInterval(() => { void emit("trade.discover", {}, { dedupeKey: `trade:${Math.floor(Date.now() / 300_000)}` }).catch(() => {}); }, 300_000);
  setInterval(() => { void emit("opportunities.scan", {}, { dedupeKey: `opps:${Math.floor(Date.now() / 900_000)}` }).catch(() => {}); }, 900_000);
  log.info("worker started", { id: WORKER_ID });
}
export function stopWorker() { running = false; wake?.(); }
