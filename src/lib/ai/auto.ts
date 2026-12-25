/**
 * Automatic model choice for people who bring their own provider and don't pin a model.
 * Cheapest first. The gateway starts at the top and only moves down the list when a model isn't
 * available to that account or its answer can't be used, so nobody pays for more model than a step needs.
 */
const AUTO: Record<string, string[]> = {
  anthropic: ["claude-haiku-5-5", "claude-sonnet-5-6"],
  openai: ["gpt-6-luna", "gpt-5-mini"],
  gemini: ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite"],
  openrouter: ["openai/gpt-6-luna", "anthropic/claude-haiku-5.5", "google/gemini-3.5-flash-lite"],
};

/** The models to try, cheapest first. Empty when the provider needs a model picked by hand. */
export function autoModels(provider: string, baseUrl?: string | null): string[] {
  if (provider !== "openai_compatible") return AUTO[provider] ?? [];
  try { return new URL(baseUrl ?? "").hostname === "openrouter.ai" ? AUTO.openrouter : []; } catch { return []; }
}
