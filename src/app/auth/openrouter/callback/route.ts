import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { publicOrigin } from "@/lib/server/origin";
import { log } from "@/lib/log";
import { COOKIE_PATH, OPENROUTER_COOKIE, openrouterBase, openRouterVerifier, redeemOpenRouter } from "@/lib/ai/openrouter";
import { testConnection } from "@/lib/ai/gateway";
import { replaceBrokenAi, saveAiConnection } from "@/lib/domain/account";

/** Where OpenRouter sends the member back, with a one-time code. A refusal carries neither code nor state. */
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req), sp = req.nextUrl.searchParams, user = await getSessionUser();
  const done = (r: string) => { const res = NextResponse.redirect(new URL(`/settings?tab=ai&connect=${r}`, origin)); res.cookies.delete({ name: OPENROUTER_COOKIE, path: COOKIE_PATH }); return res; };
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/settings?tab=ai")}`, origin));
  if (user.suspended) return NextResponse.redirect(new URL("/suspended", origin));
  const code = sp.get("code");
  if (!code) return done("declined");
  const verifier = openRouterVerifier(req.cookies.get(OPENROUTER_COOKIE)?.value, sp.get("state"), user.id);
  if (!verifier) return done("failed");
  try {
    const apiKey = await redeemOpenRouter(code, verifier), baseUrl = openrouterBase();
    const t = await testConnection("openai_compatible", apiKey, null, baseUrl);
    if (!t.ok) { log.warn("openrouter key didn't work", { error: t.error }); return done(t.kind === "credit" ? "credit" : "failed"); }
    await saveAiConnection(user.id, { provider: "openai_compatible", label: "OpenRouter", model: null, baseUrl, apiKey, makeDefault: true, fallbackAuthorized: false });
    await replaceBrokenAi(user.id, baseUrl);
    return done("connected");
  } catch (e) { log.error("openrouter connect failed", { error: (e as Error).message }); return done("failed"); }
}
