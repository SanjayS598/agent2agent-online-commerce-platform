import { NextResponse, type NextRequest } from "next/server";
import { chatgptConfigured, discovery, FLOW_COOKIE, newFlow, sealFlow } from "@/lib/server/chatgpt-oidc";
import { publicOrigin } from "@/lib/server/origin";
import { serverEnv } from "@/lib/env";
import { log } from "@/lib/log";

/** Starts Sign in with ChatGPT. */
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const n = req.nextUrl.searchParams.get("next") ?? "/home";
  const next = n.startsWith("/") && !n.startsWith("//") ? n : "/home";
  if (!chatgptConfigured()) return NextResponse.redirect(new URL("/login?error=chatgpt_unavailable", origin));
  try {
    const d = await discovery();
    const f = newFlow(next);
    const url = new URL(d.authorization_endpoint);
    url.search = new URLSearchParams({ response_type: "code", client_id: serverEnv.chatgptClientId!, redirect_uri: `${origin}/auth/chatgpt/callback`, scope: "openid profile email", state: f.state, nonce: f.nonce, code_challenge: f.challenge, code_challenge_method: "S256" }).toString();
    const res = NextResponse.redirect(url);
    res.cookies.set(FLOW_COOKIE, sealFlow(f), { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://"), path: "/auth/chatgpt", maxAge: 600 });
    return res;
  } catch (e) {
    log.error("chatgpt sign-in start failed", { err: String(e) });
    return NextResponse.redirect(new URL("/login?error=chatgpt_failed", origin));
  }
}
