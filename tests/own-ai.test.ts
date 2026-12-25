import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { autoModels } from "@/lib/ai/auto";
import { httpError } from "@/lib/ai/json";
import { testConnection } from "@/lib/ai/gateway";
import { openRouterVerifier, redeemOpenRouter, startOpenRouter } from "@/lib/ai/openrouter";
import { describeFee, platformFee } from "@/lib/domain/fees";
import { feeForPlan, isOwnAi, proPaysOffAt, proPrice, trialEnd, trialSignupsEnding } from "@/lib/domain/plans";

beforeAll(() => { process.env.APP_ENCRYPTION_KEY = "ab".repeat(32); for (const k of ["PLATFORM_FEE_BPS", "PRO_FEE_BPS", "PICKUP_FEE_BPS", "FEE_OVER_BPS", "FEE_TIER_CENTS", "OWN_AI_FEE_BPS", "PRO_OWN_AI_FEE_BPS", "OPENROUTER_TEST_HOST"]) delete process.env[k]; });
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
    expect([feeForPlan("free"), feeForPlan("free", true), feeForPlan("pro"), feeForPlan("pro", true)].map((r) => r.bps)).toEqual([700, 600, 500, 450]);
    process.env.OWN_AI_FEE_BPS = "900";
    expect(feeForPlan("free", true).bps).toBe(700);
  });
  it("halves above the tier, and caps pickups", () => {
    expect(describeFee(feeForPlan("free"))).toBe("7% of the first $50, then 3.5%");
    expect(feeForPlan("free", false, true).bps).toBe(450);
    expect(feeForPlan("pro", true, true).bps).toBe(450);
    expect(proPaysOffAt()).toBe(5);
    expect(proPaysOffAt(true)).toBe(6);
  });
  it("prices Pro with a real margin on every option, and 10% off by the year", () => {
    const kept = (cents: number) => cents * (1 - 0.029 - 0.007) - 30; // Stripe's cut
    for (const own of [false, true]) {
      const cost = own ? 200 : 250; // $2 for Connect, and up to 50¢ of AI when it's ours
      expect(proPrice("year", own) * 10).toBe(proPrice("month", own) * 12 * 9);
      for (const monthly of [kept(proPrice("month", own)), kept(proPrice("year", own)) / 12]) expect(monthly - cost).toBeGreaterThan(125);
    }
  });
  it("covers a sale's own payment costs from $50 up, on every plan", () => {
    // Stripe: 2.9% + 30¢ on the charge, 0.25% + 25¢ on the payout. 6% tax, plus $10 shipping unless it's picked up.
    const cost = (p: number, ship: number) => (p * 1.06 + ship) * 0.029 + 30 + p * 0.0025 + 25;
    for (let p = 5000; p <= 5_000_000; p += 2500) {
      for (const own of [false, true]) expect(platformFee(p, feeForPlan("free", own))).toBeGreaterThan(cost(p, 1000));
      expect(platformFee(p, feeForPlan("pro"))).toBeGreaterThan(cost(p, 1000) - 1);
      expect(platformFee(p, feeForPlan("free", false, true))).toBeGreaterThan(cost(p, 0));
    }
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

describe("the free Pro trial", () => {
  afterEach(() => { delete process.env.PRO_TRIAL_DAYS; });
  it("runs 14 days from signup, or from launch for older accounts", () => {
    expect(trialEnd("2027-02-01T10:00:00Z")?.toISOString()).toBe("2027-02-15T10:00:00.000Z");
    expect(trialEnd("2026-06-01T00:00:00Z")?.toISOString()).toBe("2027-01-08T00:00:00.000Z");
    process.env.PRO_TRIAL_DAYS = "0";
    expect(trialEnd("2027-02-01T10:00:00Z")).toBeNull();
    expect(trialSignupsEnding(0, Date.now())).toBeNull();
  });
  it("finds exactly the signups whose trial ends in a window", () => {
    const at = (s: string) => Date.parse(s), D = 864e5;
    for (const now of [at("2026-12-26T00:00:00Z"), at("2027-01-07T12:00:00Z"), at("2027-01-08T00:00:00Z"), at("2027-01-12T00:00:00Z"), at("2027-03-01T00:00:00Z")]) {
      const r = trialSignupsEnding(now - 3 * D, now);
      for (let c = at("2026-12-01T00:00:00Z"); c < now; c += D / 2) {
        const iso = new Date(c).toISOString(), end = trialEnd(iso)!.getTime();
        const found = !!r && iso <= r.to && (!r.from || iso > r.from);
        expect(found).toBe(end > now - 3 * D && end <= now);
      }
    }
  });
});

describe("automatic model choice", () => {
  it("recommends a model for every known provider", () => {
    for (const b of ["https://api.groq.com/openai/v1", "https://api.mistral.ai/v1", "https://api.deepseek.com/v1", "https://api.x.ai/v1", "https://api.together.xyz/v1", OR]) expect(autoModels("openai_compatible", b).length).toBeGreaterThan(1);
    for (const p of ["anthropic", "openai", "gemini"]) expect(autoModels(p).length).toBeGreaterThan(1);
  });
  it("asks for little thinking, and drops the hint if a model refuses it", async () => {
    const sent: { reasoning_effort?: string; response_format?: { type: string } }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { const b = JSON.parse(init.body as string); sent.push(b); return b.reasoning_effort ? new Response("Unsupported parameter: reasoning_effort", { status: 400 }) : reply('{"ok":true}'); }));
    expect(await testConnection("openai", "k-12345678")).toEqual({ ok: true, model: "gpt-6-luna" });
    expect(sent.map((b) => [b.reasoning_effort, b.response_format?.type])).toEqual([["low", "json_schema"], [undefined, "json_schema"]]);
  });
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
