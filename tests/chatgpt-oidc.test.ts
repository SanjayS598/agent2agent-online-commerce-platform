import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
beforeAll(() => { process.env.APP_ENCRYPTION_KEY = "test-key-for-flow-cookie-signing-000000"; });

describe("ChatGPT sign-in flow cookie", () => {
  it("round-trips and carries a PKCE S256 challenge", async () => {
    const { newFlow, sealFlow, openFlow } = await import("@/lib/server/chatgpt-oidc");
    const f = newFlow("/home");
    expect(f.challenge).not.toBe(f.verifier);
    expect(openFlow(sealFlow(f))).toMatchObject({ state: f.state, nonce: f.nonce, verifier: f.verifier, next: "/home" });
  });
  it("rejects a tampered cookie", async () => {
    const { newFlow, sealFlow, openFlow } = await import("@/lib/server/chatgpt-oidc");
    const [v, mac] = sealFlow(newFlow("/home")).split(".");
    const forged = Buffer.from(JSON.stringify({ state: "x", nonce: "x", verifier: "x", next: "//evil.example", exp: Date.now() + 1e6 })).toString("base64url");
    expect(openFlow(`${forged}.${mac}`)).toBeNull();
    expect(openFlow(`${v}.AAAA`)).toBeNull();
    expect(openFlow(undefined)).toBeNull();
  });
});
