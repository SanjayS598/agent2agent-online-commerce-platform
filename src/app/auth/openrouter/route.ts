import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { publicOrigin } from "@/lib/server/origin";
import { COOKIE_PATH, OPENROUTER_COOKIE, startOpenRouter } from "@/lib/ai/openrouter";

/** Sends a member to OpenRouter to approve a key for their agent. */
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req), user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/settings?tab=ai")}`, origin));
  if (user.suspended) return NextResponse.redirect(new URL("/suspended", origin));
  const { url, cookie } = startOpenRouter(origin, user.id), res = NextResponse.redirect(url);
  res.cookies.set(OPENROUTER_COOKIE, cookie, { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://"), path: COOKIE_PATH, maxAge: 600 });
  return res;
}
