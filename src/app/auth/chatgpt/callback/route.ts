import { NextResponse, type NextRequest } from "next/server";
import { FLOW_COOKIE, openFlow, redeem } from "@/lib/server/chatgpt-oidc";
import { publicOrigin } from "@/lib/server/origin";
import { db } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { log } from "@/lib/log";
import { afterSignup } from "@/lib/routes";

/**
 * Finishes Sign in with ChatGPT: verifies state/PKCE/nonce, finds or creates the Amidly account,
 * then mints a normal Supabase session (one-time magic-link token, verified server-side).
 * An existing email account is only linked when ChatGPT says the email is verified.
 */
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const fail = (code: string) => { const r = NextResponse.redirect(new URL(`/login?error=${code}`, origin)); r.cookies.delete({ name: FLOW_COOKIE, path: "/auth/chatgpt" }); return r; };
  const flow = openFlow(req.cookies.get(FLOW_COOKIE)?.value);
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return fail(sp.get("error") === "access_denied" ? "chatgpt_denied" : "chatgpt_failed");
  if (!flow || !sp.get("code") || sp.get("state") !== flow.state) return fail("chatgpt_failed");

  try {
    const who = await redeem(sp.get("code")!, flow.verifier, flow.nonce, `${origin}/auth/chatgpt/callback`);
    if (!who.email) return fail("chatgpt_no_email");

    const { data: linked } = await db().from("oauth_identities").select("user_id").eq("provider", "chatgpt").eq("subject", who.sub).maybeSingle();
    let email = who.email;
    if (linked) {
      const { data } = await db().auth.admin.getUserById(linked.user_id);
      if (!data.user?.email) return fail("chatgpt_failed");
      email = data.user.email;
    } else {
      const created = await db().auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: who.name ?? "" } });
      if (created.error && !/already|exists|registered/i.test(created.error.message)) throw created.error;
      if (created.error && !who.emailVerified) return fail("chatgpt_email_in_use");
    }

    const link = await db().auth.admin.generateLink({ type: "magiclink", email });
    if (link.error || !link.data.properties?.hashed_token) throw link.error ?? new Error("no token");
    const userId = link.data.user.id;
    await db().from("oauth_identities").upsert({ provider: "chatgpt", subject: who.sub, user_id: userId, email: who.email, last_login_at: new Date().toISOString() }, { onConflict: "provider,subject" });

    const { error } = await (await supabaseServer()).auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
    if (error) throw error;
    const { data: p } = await db().from("profiles").select("onboarding_completed_at").eq("id", userId).maybeSingle();
    const res = NextResponse.redirect(new URL(p?.onboarding_completed_at ? flow.next : afterSignup(flow.next), origin));
    res.cookies.delete({ name: FLOW_COOKIE, path: "/auth/chatgpt" });
    return res;
  } catch (e) {
    log.error("chatgpt sign-in failed", { err: String(e) });
    return fail("chatgpt_failed");
  }
}
