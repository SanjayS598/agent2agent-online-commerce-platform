import { z } from "zod";
import { route, bad, forbidden } from "@/lib/server/http";
import { checkBaseUrl, listModels } from "@/lib/ai/endpoints";

/** Lists the models a key can use. Nothing is stored. */
export const POST = route({
  rate: [20, 60],
  body: z.object({ provider: z.enum(["anthropic", "openai", "gemini", "openai_compatible"]), apiKey: z.string().trim().max(400).default(""), baseUrl: z.string().url().max(300).nullish() }),
}, async ({ body, via }) => {
  if (via !== "session") throw forbidden();
  if (body.baseUrl) { const err = checkBaseUrl(body.baseUrl); if (err) throw bad(err, "bad_endpoint"); }
  if (body.provider !== "openai_compatible" && body.apiKey.length < 8) throw bad("Paste your API key first.");
  try {
    return { models: (await listModels(body.provider, body.apiKey, body.baseUrl)).slice(0, 400) };
  } catch (e) {
    throw bad(`Couldn't load models: ${(e as Error).message}`.slice(0, 200), "models_failed");
  }
});
