/**
 * The models we recommend for each provider, best fit first. A negotiation turn is short and has to come back as
 * valid JSON, so the pick is the lowest-priced current model with structured output that isn't a tiny one.
 *
 * Without a pinned model the gateway starts at the top and moves down only when a model isn't available to that
 * account or its answer can't be used. Names were checked against each provider's own docs on 2026-12-25; providers
 * retire models often, so check again when one starts failing.
 */
export interface Recommended { models: string[]; why: string }

const RECOMMENDED: Record<string, Recommended> = {
  anthropic: { models: ["claude-haiku-5-5", "claude-sonnet-5-6"], why: "Anthropic's lowest-priced model, and the one Amidly itself runs on." },
  openai: { models: ["gpt-6-luna", "gpt-5-mini"], why: "OpenAI's lowest-priced current model, with reliable structured answers." },
  gemini: { models: ["gemini-3.5-flash-lite", "gemini-3.8-flash"], why: "Google's low-cost model that's open to new accounts." },
  openrouter: { models: ["openai/gpt-6-luna", "anthropic/claude-haiku-5.5", "google/gemini-3.5-flash-lite"], why: "Among the lowest-priced models there, with Claude and Gemini as backups on the same key." },
  groq: { models: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"], why: "The larger of Groq's low-cost open models, with strict structured answers." },
  mistral: { models: ["mistral-small-latest", "mistral-medium-latest"], why: "Low cost, with structured answers. Always points to the newest Small." },
  deepseek: { models: ["deepseek-flash", "deepseek-v4-pro"], why: "DeepSeek's low-cost model. Half price outside its peak hours." },
  xai: { models: ["grok-4.3", "grok-4.7"], why: "xAI's lowest-priced chat model, though it costs more than most here." },
  together: { models: ["zai-org/GLM-5.3-Flash", "MiniMaxAI/MiniMax-M3.1-Flash"], why: "Low cost, with structured answers." },
};
const HOSTS: Record<string, string> = {
  "openrouter.ai": "openrouter", "api.groq.com": "groq", "api.mistral.ai": "mistral", "api.deepseek.com": "deepseek", "api.x.ai": "xai", "api.together.xyz": "together",
};

/** Our recommendation for a connection, or null when we don't know the provider. */
export function recommendedFor(provider: string, baseUrl?: string | null): Recommended | null {
  if (provider !== "openai_compatible") return RECOMMENDED[provider] ?? null;
  try { return RECOMMENDED[HOSTS[new URL(baseUrl ?? "").hostname] ?? ""] ?? null; } catch { return null; }
}
/** The models to try, in order. Empty when the provider needs a model picked by hand. */
export const autoModels = (provider: string, baseUrl?: string | null) => recommendedFor(provider, baseUrl)?.models ?? [];
