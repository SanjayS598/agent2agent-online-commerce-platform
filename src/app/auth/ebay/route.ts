import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { publicOrigin } from "@/lib/server/origin";
import { randomToken } from "@/lib/security/crypto";
import { consentUrl, EBAY_COOKIE, ebaySellingEnabled, sealState } from "@/lib/marketplaces/ebay";

/** Sends a member to eBay to approve the connection. Their eBay password never touches Amidly. */
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req), user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/connections", origin));
  if (user.suspended) return NextResponse.redirect(new URL("/suspended", origin));
  if (!ebaySellingEnabled()) return NextResponse.redirect(new URL("/connections?ebay=off", origin));
  const state = randomToken(18), res = NextResponse.redirect(consentUrl(state));
  res.cookies.set(EBAY_COOKIE, sealState(state, user.id), { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://"), path: "/auth/ebay", maxAge: 600 });
  return res;
}
