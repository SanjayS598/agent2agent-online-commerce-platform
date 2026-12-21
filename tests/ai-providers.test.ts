import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { parseJson } from "@/lib/ai/json";
import { openaiAdapter, openaiCompatibleAdapter } from "@/lib/ai/providers/openai";
import { geminiAdapter } from "@/lib/ai/providers/gemini";

const schema = z.object({ ok: z.boolean(), price: z.number() });
const req = { purpose: "test", tier: "routine" as const, system: "sys", content: [{ type: "text" as const, text: "hi" }], schema };
const reply = (content: string) => new Response(JSON.stringify({ model: "m", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200 });

afterEach(() => vi.unstubAllGlobals());

describe("parseJson", () => {
  it("reads plain JSON, fenced JSON and JSON inside prose", () => {
    expect(parseJson('{"ok":true,"price":5}', schema)).toEqual({ ok: true, price: 5 });
    expect(parseJson('```json\n{"ok":false,"price":1}\n```', schema)).toEqual({ ok: false, price: 1 });
    expect(parseJson('Sure! Here you go: {"ok":true,"price":2} Hope that helps.', schema)).toEqual({ ok: true, price: 2 });
  });
  it("rejects output that doesn't match the schema", () => {
    expect(() => parseJson('{"ok":"yes"}', schema)).toThrow(/schema/);
    expect(() => parseJson("no json here", schema)).toThrow(/malformed/);
  });
});

describe("OpenAI-compatible adapter", () => {
  it("steps down to JSON mode when a model rejects json_schema", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const b = JSON.parse(init.body as string); bodies.push(b);
      return (b.response_format as { type: string } | undefined)?.type === "json_schema" ? new Response("response_format not supported", { status: 400 }) : reply('{"ok":true,"price":9}');
    }));
    const r = await openaiCompatibleAdapter.structured(req, { apiKey: "k", model: "llama-3.3-70b", baseUrl: "https://api.groq.com/openai/v1" });
    expect(r.data).toEqual({ ok: true, price: 9 });
    expect(bodies.map((b) => (b.response_format as { type: string } | undefined)?.type)).toEqual(["json_schema", "json_object"]);
    expect((bodies[1].messages as { content: string }[])[0].content).toContain("JSON Schema");
    expect(bodies[0].max_tokens).toBeDefined();
  });
  it("falls back to a plain prompt for servers without any JSON mode", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++n < 3 ? new Response("bad", { status: 400 }) : reply('Answer: {"ok":false,"price":3}'))));
    const r = await openaiCompatibleAdapter.structured(req, { apiKey: "", model: "qwen", baseUrl: "http://host.docker.internal:11434/v1" });
    expect(r.data).toEqual({ ok: false, price: 3 });
  });
  it("uses max_completion_tokens on OpenAI itself and reports a bad key", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { body = JSON.parse(init.body as string); return new Response("nope", { status: 401 }); }));
    await expect(openaiAdapter.structured(req, { apiKey: "sk-bad", model: "gpt-5-mini" })).rejects.toMatchObject({ kind: "auth" });
    expect(body.max_completion_tokens).toBeDefined();
    expect(body.max_tokens).toBeUndefined();
  });
  it("needs a model for generic endpoints", async () => {
    await expect(openaiCompatibleAdapter.structured(req, { apiKey: "k", baseUrl: "https://x.example/v1" })).rejects.toThrow(/model/);
  });
});

describe("Gemini adapter", () => {
  it("retries without the native schema when Gemini rejects it", async () => {
    const configs: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const b = JSON.parse(init.body as string); configs.push(b.generationConfig);
      if (b.generationConfig.responseJsonSchema) return new Response('{"error":{"message":"Invalid JSON payload"}}', { status: 400 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true,"price":4}' }] } }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 } }), { status: 200 });
    }));
    const r = await geminiAdapter.structured(req, { apiKey: "g", model: "gemini-2.5-flash" });
    expect(r.data).toEqual({ ok: true, price: 4 });
    expect(configs).toHaveLength(2);
  });
  it("treats an invalid key as an auth error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"API key not valid. Please pass a valid API key."}}', { status: 400 })));
    await expect(geminiAdapter.structured(req, { apiKey: "bad" })).rejects.toMatchObject({ kind: "auth" });
  });
});
