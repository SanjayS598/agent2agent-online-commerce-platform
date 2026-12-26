import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
const saved: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/admin", () => ({ db: () => ({ from: () => ({ insert: async (r: Record<string, unknown>) => { saved.push(r); return {}; } }) }), must: (x: unknown) => x }));
import { aiAvailable, structured } from "@/lib/ai/gateway";
import { serverEnv } from "@/lib/env";

const KEYS = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "PLATFORM_MODEL_COMPLEX", "PLATFORM_MODEL_ROUTINE"];
beforeEach(() => { saved.length = 0; for (const k of KEYS) delete process.env[k]; });
afterEach(() => { vi.unstubAllGlobals(); for (const k of KEYS) delete process.env[k]; });
const ask = (tier: "routine" | "complex" = "routine") => structured({ purpose: "t", tier, system: "s", content: [{ type: "text", text: "hi" }], schema: z.object({ ok: z.boolean() }) });
function openai(answer: (model: string) => Response) {
  const asked: { url: string; auth: string; model: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { const { model } = JSON.parse(init.body as string); asked.push({ url, model, auth: (init.headers as Record<string, string>).Authorization }); return answer(model); }));
  return asked;
}
const yes = (model: string) => new Response(JSON.stringify({ model, choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));

describe("whose AI Amidly runs on", () => {
  it("is off without a key", async () => { expect(await aiAvailable()).toBe(false); expect(await ask()).toEqual({ ok: false, reason: "no_provider" }); });
  it("runs on OpenAI with only its key, and counts the cost as Amidly's", async () => {
    process.env.OPENAI_API_KEY = "sk-x"; const asked = openai(yes);
    expect(await ask()).toMatchObject({ ok: true, provider: "platform", model: "gpt-6-luna" });
    expect(asked).toEqual([{ url: "https://api.openai.com/v1/chat/completions", model: "gpt-6-luna", auth: "Bearer sk-x" }]);
    expect(saved[0]).toMatchObject({ provider: "platform", cost_micros: 150, ok: true });
  });
  it("tries the next model if the account can't use the first", async () => {
    process.env.OPENAI_API_KEY = "sk-x"; const asked = openai((m) => (m === "gpt-6-luna" ? new Response('{"error":{"message":"The model does not exist"}}', { status: 404 }) : yes(m)));
    expect(await ask()).toMatchObject({ ok: true, model: "gpt-5.6-luna" }); expect(asked.map((a) => a.model)).toEqual(["gpt-6-luna", "gpt-5.6-luna"]);
  });
  it("uses a chosen model for its own kind of step, and ignores one from the other company", async () => {
    Object.assign(process.env, { OPENAI_API_KEY: "sk-x", PLATFORM_MODEL_COMPLEX: "gpt-6-sol", PLATFORM_MODEL_ROUTINE: "claude-haiku-5-5" }); const asked = openai(yes);
    await ask("complex"); await ask(); expect(asked.map((a) => a.model)).toEqual(["gpt-6-sol", "gpt-6-luna"]);
    delete process.env.OPENAI_API_KEY; process.env.ANTHROPIC_API_KEY = "a"; expect([serverEnv.modelComplex, serverEnv.modelRoutine]).toEqual(["claude-haiku-5-5", "claude-haiku-5-5"]);
  });
  it("prefers OpenAI when both keys are set", () => { process.env.ANTHROPIC_API_KEY = "a"; expect(serverEnv.platformAi?.provider).toBe("anthropic"); process.env.OPENAI_API_KEY = "o"; expect(serverEnv.platformAi?.provider).toBe("openai"); });
});
