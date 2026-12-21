/** Centralised, validated environment access. Server-only values never reach the client bundle. */
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}
const opt = (name: string) => (process.env[name] && process.env[name]!.trim() !== "" ? process.env[name]!.trim() : undefined);

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  stripePublishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || undefined,
};

export const serverEnv = {
  get supabaseSecretKey() { return req("SUPABASE_SECRET_KEY"); },
  get encryptionKey() { return req("APP_ENCRYPTION_KEY"); },
  get cronSecret() { return req("INTERNAL_CRON_SECRET"); },
  get anthropicKey() { return opt("ANTHROPIC_API_KEY"); },
  /** Lets people connect models on private networks (Ollama, LM Studio). Off by default: it widens SSRF reach. */
  get aiAllowLocalEndpoints() { return opt("AI_ALLOW_LOCAL_ENDPOINTS") === "1"; },
  get stripeSecretKey() { return opt("STRIPE_SECRET_KEY"); },
  get stripeWebhookSecret() { return opt("STRIPE_WEBHOOK_SECRET"); },
  get easypostKey() { return opt("EASYPOST_API_KEY"); },
  get easypostWebhookSecret() { return opt("EASYPOST_WEBHOOK_SECRET"); },
  /** Sandbox time compression: how long simulated carrier steps take. */
  get sandboxShippingStepMs() { return Number(opt("SANDBOX_SHIPPING_STEP_MS") ?? 15000); },
  get negotiationTurnDelayMs() { return Number(opt("NEGOTIATION_TURN_DELAY_MS") ?? 2500); },
  get inspectionWindowMs() { return Number(opt("INSPECTION_WINDOW_MS") ?? 20000); },
  get platformFeeBps() { return Number(opt("PLATFORM_FEE_BPS") ?? 400); },
  get modelComplex() { return opt("PLATFORM_MODEL_COMPLEX") ?? "claude-haiku-5-5"; },
  get modelRoutine() { return opt("PLATFORM_MODEL_ROUTINE") ?? "claude-haiku-5-5"; },
  /** Sign in with ChatGPT (OpenID Connect). Requires a client registered with OpenAI. */
  get chatgptClientId() { return opt("CHATGPT_OAUTH_CLIENT_ID"); },
  get chatgptClientSecret() { return opt("CHATGPT_OAUTH_CLIENT_SECRET"); },
  get chatgptIssuer() { return opt("CHATGPT_OAUTH_ISSUER") ?? "https://auth.openai.com"; },
  get embeddedWorker() { return opt("EMBEDDED_WORKER") !== "false"; },
};
