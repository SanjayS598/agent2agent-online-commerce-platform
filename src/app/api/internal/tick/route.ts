import { route } from "@/lib/server/http";
import { processBatch } from "@/lib/worker/run";
import { emit } from "@/lib/domain/events";

/** For serverless deployments without a long-running worker: a scheduler calls this every minute with the cron secret. */
export const POST = route({ auth: "cron", rate: [120, 60] }, async () => {
  await emit("system.tick", {}, { dedupeKey: `tick:${Math.floor(Date.now() / 30000)}` });
  let total = 0;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) { const n = await processBatch(20); total += n; if (n === 0) break; }
  return { processed: total };
});
