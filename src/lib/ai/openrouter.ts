import "server-only";
import { createHash } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { decryptSecret, encryptSecret, randomToken, safeEqual } from "@/lib/security/crypto";

/**
 * "Sign in with OpenRouter": OAuth with PKCE. The person approves a key on OpenRouter's own page and we
 * receive it directly, so there is nothing to copy. No client registration or secret is involved.
 * https://openrouter.ai/docs/guides/overview/auth/oauth
 */
export const OPENROUTER_COOKIE = "am_openrouter";
export const COOKIE_PATH = "/auth/openrouter";
/** Pre-filled spending cap on the new key, in USD. The person can change it before approving. */
const SUGGESTED_LIMIT_USD = "10";

export const openrouterBase = () => `${serverEnv.openrouterHost}/api/v1`;

export function startOpenRouter(origin: string, userId: string) {
  const verifier = randomToken(48), state = randomToken(18);
  const url = new URL("/auth", serverEnv.openrouterHost);
  url.search = new URLSearchParams({
    callback_url: `${origin}/auth/openrouter/callback`, code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256", state, key_label: "Amidly", limit: SUGGESTED_LIMIT_USD,
  }).toString();
  return { url: url.toString(), cookie: encryptSecret(JSON.stringify({ kind: "openrouter", verifier, state, userId, exp: Date.now() + 10 * 60_000 })) };
}

/** Returns the PKCE verifier when the callback belongs to this member's own, unexpired sign-in. */
export function openRouterVerifier(cookie: string | undefined, state: string | null, userId: string): string | null {
  if (!cookie || !state) return null;
  try {
    const f = JSON.parse(decryptSecret(cookie)) as { kind: string; verifier: string; state: string; userId: string; exp: number };
    return f.kind === "openrouter" && f.userId === userId && f.exp > Date.now() && safeEqual(f.state, state) ? f.verifier : null;
  } catch { return null; }
}

export async function redeemOpenRouter(code: string, verifier: string): Promise<string> {
  const res = await fetch(`${openrouterBase()}/auth/keys`, {
    method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  });
  if (!res.ok) throw new Error(`OpenRouter key exchange failed (${res.status})`);
  const { key } = (await res.json()) as { key?: unknown };
  if (typeof key !== "string" || key.length < 8) throw new Error("OpenRouter returned no key");
  return key;
}
