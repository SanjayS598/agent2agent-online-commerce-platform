/** Starts the embedded event worker alongside the Next.js server (disable with EMBEDDED_WORKER=false when running `npm run worker` separately). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.EMBEDDED_WORKER === "false") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const g = globalThis as unknown as { __exchangeWorker?: boolean };
  if (g.__exchangeWorker) return; // survive dev hot reloads
  g.__exchangeWorker = true;
  const { startWorker } = await import("./lib/worker/run");
  startWorker();
}
