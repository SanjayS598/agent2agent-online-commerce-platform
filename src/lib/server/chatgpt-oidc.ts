import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";

/**
 * Sign in with ChatGPT: a standard OpenID Connect authorization-code flow with PKCE (S256).
 * Endpoints come from the issuer's discovery document, so nothing about OpenAI's URLs is hard-coded
 * beyond the issuer (CHATGPT_OAUTH_ISSUER, default https://auth.openai.com).
 */
export const chatgptConfigured = () => !!serverEnv.chatgptClientId;

type Discovery = { issuer: string; authorization_endpoint: string; token_endpoint: string; userinfo_endpoint?: string };
let cached: { at: number; doc: Discovery } | null = null;
export async function discovery(): Promise<Discovery> {
  if (cached && Date.now() - cached.at < 3600_000) return cached.doc;
  const res = await fetch(`${serverEnv.chatgptIssuer.replace(/\/$/, "")}/.well-known/openid-configuration`, { cache: "no-store" });
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status})`);
  const doc = (await res.json()) as Discovery;
  if (!doc.authorization_endpoint || !doc.token_endpoint) throw new Error("OIDC discovery document is incomplete");
  cached = { at: Date.now(), doc };
  return doc;
}

const b64u = (b: Buffer) => b.toString("base64url");
export function newFlow(next: string) {
  const verifier = b64u(randomBytes(32));
  return { state: b64u(randomBytes(16)), nonce: b64u(randomBytes(16)), verifier, challenge: b64u(createHash("sha256").update(verifier).digest()), next };
}

/** Flow state lives in a short-lived, HttpOnly, HMAC-signed cookie. */
export const FLOW_COOKIE = "ex_chatgpt_flow";
const sign = (v: string) => b64u(createHmac("sha256", serverEnv.encryptionKey).update(`chatgpt-flow:${v}`).digest());
export function sealFlow(f: { state: string; nonce: string; verifier: string; next: string }) {
  const v = b64u(Buffer.from(JSON.stringify({ ...f, exp: Date.now() + 10 * 60_000 })));
  return `${v}.${sign(v)}`;
}
export function openFlow(cookie: string | undefined): { state: string; nonce: string; verifier: string; next: string } | null {
  if (!cookie) return null;
  const [v, mac] = cookie.split(".");
  if (!v || !mac) return null;
  const a = Buffer.from(mac), b = Buffer.from(sign(v));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const f = JSON.parse(Buffer.from(v, "base64url").toString());
  return f.exp > Date.now() ? f : null;
}

export type ChatGPTIdentity = { sub: string; email: string | null; emailVerified: boolean; name: string | null };

/** Exchanges the code at the token endpoint (direct TLS back-channel) and validates the ID token claims. */
export async function redeem(code: string, verifier: string, nonce: string, redirectUri: string): Promise<ChatGPTIdentity> {
  const d = await discovery();
  const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: serverEnv.chatgptClientId!, code_verifier: verifier });
  if (serverEnv.chatgptClientSecret) form.set("client_secret", serverEnv.chatgptClientSecret);
  const res = await fetch(d.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form, cache: "no-store" });
  if (!res.ok) throw new Error(`token exchange failed (${res.status})`);
  const tok = (await res.json()) as { id_token?: string; access_token?: string };
  if (!tok.id_token) throw new Error("no id_token returned");
  const claims = JSON.parse(Buffer.from(tok.id_token.split(".")[1] ?? "", "base64url").toString()) as Record<string, unknown>;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== d.issuer) throw new Error("id_token issuer mismatch");
  if (!aud.includes(serverEnv.chatgptClientId)) throw new Error("id_token audience mismatch");
  if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now() - 60_000) throw new Error("id_token expired");
  if (claims.nonce !== nonce) throw new Error("id_token nonce mismatch");
  if (typeof claims.sub !== "string" || !claims.sub) throw new Error("id_token has no subject");
  let email = typeof claims.email === "string" ? claims.email : null;
  let verified = claims.email_verified === true;
  let name = typeof claims.name === "string" ? claims.name : null;
  if ((!email || !name) && d.userinfo_endpoint && tok.access_token) {
    const u = await fetch(d.userinfo_endpoint, { headers: { authorization: `Bearer ${tok.access_token}` }, cache: "no-store" });
    if (u.ok) {
      const info = (await u.json()) as Record<string, unknown>;
      if (info.sub === claims.sub) {
        email ??= typeof info.email === "string" ? info.email : null;
        verified ||= info.email_verified === true;
        name ??= typeof info.name === "string" ? info.name : null;
      }
    }
  }
  return { sub: claims.sub, email: email?.toLowerCase() ?? null, emailVerified: verified, name };
}
