import { NextResponse, type NextRequest } from "next/server";
import { publicOrigin } from "@/lib/server/origin";
import { supabaseServer } from "@/lib/supabase/server";

/** OAuth / email-link landing: exchanges the one-time code for a session cookie. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const nextParam = req.nextUrl.searchParams.get("next") ?? "/home";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/home";
  if (code) {
    const { error } = await (await supabaseServer()).auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, publicOrigin(req)));
  }
  return NextResponse.redirect(new URL("/login?error=link", publicOrigin(req)));
}
