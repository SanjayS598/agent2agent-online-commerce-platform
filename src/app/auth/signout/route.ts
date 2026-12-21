import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { isSameOrigin, publicOrigin } from "@/lib/server/origin";

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return new NextResponse(null, { status: 403 });
  await (await supabaseServer()).auth.signOut();
  return NextResponse.redirect(new URL("/", publicOrigin(req)), { status: 303 });
}
