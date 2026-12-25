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
  /**
   * Seller fees, in basis points. They're set to cover costs, not to profit. A card payment costs 2.9% + 30¢ on the
   * whole charge and a payout 0.25% + 25¢, so anything under about 3.3% loses money at any size. The higher rate on the
   * first FEE_TIER_CENTS of each sale pays for the fixed cents, plus hosting, the database and AI. Not covered per sale:
   * Connect's $2 for each seller paid in a month, which a seller with one small sale doesn't earn back.
   */
  get platformFeeBps() { return Number(opt("PLATFORM_FEE_BPS") ?? 700); },
  get proFeeBps() { return Number(opt("PRO_FEE_BPS") ?? 500); },
  /** For people whose agent runs on their own AI provider. */
  get ownAiFeeBps() { return Number(opt("OWN_AI_FEE_BPS") ?? 600); },
  get proOwnAiFeeBps() { return Number(opt("PRO_OWN_AI_FEE_BPS") ?? 450); },
  /** The most anyone pays when the buyer picks the item up. */
  get pickupFeeBps() { return Number(opt("PICKUP_FEE_BPS") ?? 450); },
  /** Every plan pays this on the part of a price above the tier. */
  get feeOverBps() { return Number(opt("FEE_OVER_BPS") ?? 350); },
  get feeTierCents() { return Number(opt("FEE_TIER_CENTS") ?? 5000); },
  /** Days of Pro every new account gets free. 0 switches the trial off. */
  get proTrialDays() { return Number(opt("PRO_TRIAL_DAYS") ?? 14); },
  get stripeProPriceId() { return opt("STRIPE_PRO_PRICE_ID"); },
  get stripeProOwnAiPriceId() { return opt("STRIPE_PRO_OWN_AI_PRICE_ID"); },
  get stripeProOwnAiYearPriceId() { return opt("STRIPE_PRO_OWN_AI_YEAR_PRICE_ID"); },
  get stripeProYearPriceId() { return opt("STRIPE_PRO_YEAR_PRICE_ID"); },
  /** How long a buying agent holds an acceptable offer while it compares the others. */
  get compareWindowMs() { return Number(opt("COMPARE_WINDOW_MS") ?? 45000); },
  get ebayClientId() { return opt("EBAY_CLIENT_ID"); },
  get ebayClientSecret() { return opt("EBAY_CLIENT_SECRET"); },
  get ebayCampaignId() { return opt("EBAY_CAMPAIGN_ID"); },
  /** The redirect name eBay issues for the app. With it, people can connect their own eBay account to sell. */
  get ebayRuName() { return opt("EBAY_RUNAME"); },
  /** Answers eBay's account-deletion notices, which it requires of every live app. */
  get ebayVerificationToken() { return opt("EBAY_VERIFICATION_TOKEN"); },
  get ebaySandbox() { return opt("EBAY_SANDBOX") === "1"; },
  /** Sends every eBay call to one other host. For automated tests only. */
  get ebayTestHost() { return process.env.NODE_ENV === "production" ? undefined : opt("EBAY_TEST_HOST"); },
  /** Reverb's public listing search. On unless switched off. */
  get reverbSearch() { return opt("REVERB_SEARCH") !== "0"; },
  /** Another host answers for Reverb in automated tests only. */
  get reverbHost() { return (process.env.NODE_ENV === "production" ? undefined : opt("REVERB_TEST_HOST")) ?? "https://api.reverb.com"; },
  /** Another host answers for OpenRouter in automated tests only. */
  get openrouterHost() { return (process.env.NODE_ENV === "production" ? undefined : opt("OPENROUTER_TEST_HOST")) ?? "https://openrouter.ai"; },
  get resendApiKey() { return opt("RESEND_API_KEY"); },
  get emailFrom() { return opt("EMAIL_FROM"); },
  get vapidPublicKey() { return opt("VAPID_PUBLIC_KEY"); },
  get vapidPrivateKey() { return opt("VAPID_PRIVATE_KEY"); },
  get vapidSubject() { return opt("VAPID_SUBJECT"); },
  get modelComplex() { return opt("PLATFORM_MODEL_COMPLEX") ?? "claude-haiku-5-5"; },
  get modelRoutine() { return opt("PLATFORM_MODEL_ROUTINE") ?? "claude-haiku-5-5"; },
  /** Sign in with ChatGPT (OpenID Connect). Requires a client registered with OpenAI. */
  get chatgptClientId() { return opt("CHATGPT_OAUTH_CLIENT_ID"); },
  get chatgptClientSecret() { return opt("CHATGPT_OAUTH_CLIENT_SECRET"); },
  get chatgptIssuer() { return opt("CHATGPT_OAUTH_ISSUER") ?? "https://auth.openai.com"; },
  get embeddedWorker() { return opt("EMBEDDED_WORKER") !== "false"; },
};
