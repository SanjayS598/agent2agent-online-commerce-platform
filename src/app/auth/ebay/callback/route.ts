import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { publicOrigin } from "@/lib/server/origin";
import { log } from "@/lib/log";
import { checkState, connectEbay, EBAY_COOKIE, EBAY_FROM, ebaySellingEnabled } from "@/lib/marketplaces/ebay";
import { resumeEbayPostings } from "@/lib/domain/postings";

/** Where eBay sends the member back, with a one-time code or a refusal. */
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req), sp = req.nextUrl.searchParams, user = await getSessionUser();
  const done = (r: string) => { const res = NextResponse.redirect(new URL(`/${req.cookies.get(EBAY_FROM)?.value === "marketplace" ? "marketplace" : "connections"}?ebay=${r}`, origin)); for (const name of [EBAY_COOKIE, EBAY_FROM]) res.cookies.delete({ name, path: "/auth/ebay" }); return res; };
  if (!user) return NextResponse.redirect(new URL("/login?next=/connections", origin));
  if (user.suspended || !ebaySellingEnabled()) return done("off");
  // eBay's "decline" link carries no state, and nothing changes on this path.
  if (sp.get("error") || !sp.get("code")) return done("declined");
  if (!checkState(req.cookies.get(EBAY_COOKIE)?.value, sp.get("state"), user.id)) return done("failed");
  try { await connectEbay(user.id, sp.get("code")!); await resumeEbayPostings(user.id); return done("connected"); }
  catch (e) { log.error("ebay connect failed", { error: (e as Error).message }); return done("failed"); }
}
