import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/lib/env";

/** Private-network endpoints (Ollama, LM Studio on this machine) are only allowed when the operator opts in. */
export const localEndpointsAllowed = () => serverEnv.aiAllowLocalEndpoints;

const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd]|0\.0\.0\.0|host\.docker\.internal$|.*\.internal$|.*\.local$)/i;

/** SSRF guard for user-supplied base URLs. Returns an error message, or null when the URL is acceptable. */
export function checkBaseUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "That isn't a valid URL."; }
  if (u.username || u.password) return "Put the key in the API key field, not the URL.";
  const isPrivate = PRIVATE.test(u.hostname);
  if (isPrivate) return localEndpointsAllowed() ? null : "Local endpoints are turned off on this server. Set AI_ALLOW_LOCAL_ENDPOINTS=1 to allow them.";
  if (u.protocol !== "https:") return "Use an HTTPS endpoint.";
  return null;
}

/** Lists the models a key can use, so people pick from real options instead of guessing IDs. */
export async function listModels(provider: string, apiKey: string, baseUrl?: string | null): Promise<string[]> {
  const t = AbortSignal.timeout(15_000);
  if (provider === "anthropic") {
    const out: string[] = [];
    for await (const m of new Anthropic({ apiKey }).models.list({ limit: 100 })) out.push(m.id);
    return out;
  }
  if (provider === "gemini") {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": apiKey }, signal: t });
    if (!res.ok) throw new Error(res.status === 400 || res.status === 403 ? "The provider rejected this key." : `HTTP ${res.status}`);
    const json = await res.json() as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    return (json.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => /^gemini/.test(n)).sort().reverse();
  }
  const base = (baseUrl || (provider === "openai" ? "https://api.openai.com/v1" : "")).replace(/\/+$/, "");
  if (!base) throw new Error("Add the base URL first.");
  const res = await fetch(`${base}/models`, { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {}, redirect: "error", signal: t });
  if (res.status === 401 || res.status === 403) throw new Error("The provider rejected this key.");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json() as { data?: { id: string }[]; models?: { name?: string; id?: string }[] };
  let ids = (json.data ?? []).map((m) => m.id);
  if (!ids.length && json.models) ids = json.models.map((m) => m.id ?? m.name ?? "").filter(Boolean);
  // OpenAI lists embeddings, audio and image models too: keep chat-capable families.
  if (provider === "openai") ids = ids.filter((id) => /^(gpt|o\d|chatgpt)/.test(id) && !/(audio|realtime|transcribe|tts|image|search|embedding)/.test(id));
  return ids.sort();
}
