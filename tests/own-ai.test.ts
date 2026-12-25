import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { autoModels } from "@/lib/ai/auto";
import { httpError } from "@/lib/ai/json";
import { testConnection } from "@/lib/ai/gateway";
import { openRouterVerifier, redeemOpenRouter, startOpenRouter } from "@/lib/ai/openrouter";
import { feeBpsForPlan, isOwnAi } from "@/lib/domain/plans";

beforeAll(() => { process.env.APP_ENCRYPTION_KEY = "ab".repeat(32); for (const k of ["PLATFORM_FEE_BPS", "PRO_FEE_BPS", "OWN_AI_FEE_BPS", "PRO_OWN_AI_FEE_BPS", "OPENROUTER_TEST_HOST"]) delete process.env[k]; });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); delete process.env.OWN_AI_FEE_BPS; });

const OR = "https://openrouter.ai/api/v1";
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200 });
/** Stubs a chat API and records which models were asked. */
function chat(answer: (model: string) => Response) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { const { model } = JSON.parse(init.body as string); asked.push(model); return answer(model); }));
  return asked;
}

describe("seller fee with your own AI", () => {
  it("is lower on both plans and never above the plan's own fee", () => {
    expect([feeBpsForPlan("free"), feeBpsForPlan("free", true), feeBpsForPlan("pro"), feeBpsForPlan("pro", true)]).toEqual([800, 700, 400, 350]);
    process.env.OWN_AI_FEE_BPS = "900";
    expect(feeBpsForPlan("free", true)).toBe(800);
  });
  it("only counts when Amidly never pays for the agent's AI", () => {
    const c = { provider: "openai", status: "active", fallback_authorized: false };
    expect(isOwnAi(c)).toBe(true);
    expect(isOwnAi({ ...c, status: "error" })).toBe(true); // paused, not moved to our AI
    expect(isOwnAi({ ...c, status: "disabled" })).toBe(false);
    expect(isOwnAi({ ...c, fallback_authorized: true })).toBe(false);
    expect(isOwnAi({ ...c, provider: "platform" })).toBe(false);
    expect(isOwnAi(null)).toBe(false);
  });
});

describe("automatic model choice", () => {
  it("knows OpenRouter by its host, and needs a pick elsewhere", () => {
    expect(autoModels("openai_compatible", OR).length).toBeGreaterThan(1);
    expect(autoModels("openai_compatible", "https://openrouter.ai.evil.example/v1")).toEqual([]);
    expect(autoModels("openai_compatible", null)).toEqual([]);
  });
  it("stays on the cheapest model when it works", async () => {
    const asked = chat(() => reply('{"ok":true}'));
    expect(await testConnection("openai_compatible", "k", null, OR)).toMatchObject({ ok: true });
    expect(asked).toEqual([autoModels("openai_compatible", OR)[0]]);
  });
  it("steps up when a model is missing or its answer is unusable", async () => {
    const [a, b] = autoModels("openai_compatible", OR);
    chat((m) => (m === a ? new Response("no such model", { status: 404 }) : reply('{"ok":true}')));
    expect(await testConnection("openai_compatible", "k", null, OR)).toEqual({ ok: true, model: b });
    chat((m) => (m === a ? reply("sorry") : reply('{"ok":true}')));
    expect(await testConnection("openai_compatible", "k", null, OR)).toEqual({ ok: true, model: b });
  });
  it("never leaves a pinned model, and doesn't retry a bad key or an empty account", async () => {
    let asked = chat(() => new Response("no such model", { status: 404 }));
    expect(await testConnection("openai_compatible", "k", "pinned", OR)).toMatchObject({ ok: false, kind: "no_model" });
    expect(new Set(asked)).toEqual(new Set(["pinned"]));
    asked = chat(() => new Response("", { status: 401 }));
    expect(await testConnection("openai_compatible", "k", null, OR)).toMatchObject({ ok: false, kind: "auth" });
    expect(asked).toHaveLength(1);
    asked = chat(() => new Response("", { status: 402 }));
    expect(await testConnection("openai_compatible", "k", null, OR)).toMatchObject({ ok: false, kind: "credit" });
    expect(asked).toHaveLength(1);
  });
  it("tells an empty OpenAI account from a rate limit", () => {
    expect(httpError(429, '{"error":{"code":"insufficient_quota"}}').kind).toBe("credit");
    expect(httpError(429, "slow down").kind).toBe("rate_limit");
  });
});

describe("Sign in with OpenRouter", () => {
  it("sends a PKCE challenge, and only the same member can finish", () => {
    const { url, cookie } = startOpenRouter("https://amidly.test", "user-1"), q = new URL(url).searchParams;
    expect(new URL(url).origin + new URL(url).pathname).toBe("https://openrouter.ai/auth");
    expect(q.get("callback_url")).toBe("https://amidly.test/auth/openrouter/callback");
    expect(q.get("code_challenge_method")).toBe("S256");
    const v = openRouterVerifier(cookie, q.get("state"), "user-1")!;
    expect(createHash("sha256").update(v).digest("base64url")).toBe(q.get("code_challenge"));
    expect(url).not.toContain(v);
    expect(openRouterVerifier(cookie, q.get("state"), "user-2")).toBeNull();
    expect(openRouterVerifier(cookie, "other", "user-1")).toBeNull();
    expect(openRouterVerifier(cookie, null, "user-1")).toBeNull();
    expect(openRouterVerifier(cookie.slice(0, -4) + "AAAA", q.get("state"), "user-1")).toBeNull();
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 11 * 60_000);
    expect(openRouterVerifier(cookie, q.get("state"), "user-1")).toBeNull();
  });
  it("exchanges the code for a key", async () => {
    let body: unknown;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => { expect(u).toBe(`${OR}/auth/keys`); body = JSON.parse(init.body as string); return Response.json({ key: "sk-or-v1-abc" }); }));
    expect(await redeemOpenRouter("c", "v")).toBe("sk-or-v1-abc");
    expect(body).toEqual({ code: "c", code_verifier: "v", code_challenge_method: "S256" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("expired", { status: 403 })));
    await expect(redeemOpenRouter("c", "v")).rejects.toThrow(/403/);
  });
});
