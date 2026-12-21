import { config } from "dotenv";
config({ path: ".env.local" });
const { startWorker } = await import("../src/lib/worker/run");
startWorker();
