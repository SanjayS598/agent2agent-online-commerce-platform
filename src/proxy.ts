import { needsSignIn } from "@/lib/routes";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";


function csp(nonce: string) {
  const supa = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const supaWs = supa.replace(/^https/, "wss");
  const dev = process.env.NODE_ENV === "development";
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://js.stripe.com${dev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are needed for animation libraries; style injection is low-risk compared to script.
    `style-src 'self' 'unsafe-inline'`,
    // The two image hosts are where eBay and Reverb keep listing photos.
    `img-src 'self' blob: data: ${supa} https://i.ebayimg.com https://rvb-img.reverb.com https://easypost-files.s3.us-west-2.amazonaws.com https://easypost-files.s3-us-west-2.amazonaws.com`,
    `media-src 'self' blob: ${supa}`,
    `font-src 'self' data:`,
    `connect-src 'self' ${supa} ${supaWs} https://api.stripe.com${dev ? " ws:" : ""}`,
    `frame-src https://js.stripe.com https://hooks.stripe.com`,
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = csp(nonce);
  const reqHeaders = new Headers(request.headers);
  reqHeaders.set("x-nonce", nonce);
  reqHeaders.set("Content-Security-Policy", policy);

  let response = NextResponse.next({ request: { headers: reqHeaders } });
  // Refresh the Supabase session cookie (rotates tokens close to expiry).
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request: { headers: reqHeaders } });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims?.sub;
  const path = request.nextUrl.pathname;

  if (!signedIn && needsSignIn(path)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/home" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  if (signedIn && (path === "/login" || path === "/signup")) {
    // The token can outlive its account or session (deleted, or signed out everywhere). Ask before sending
    // them to /home, which would send them straight back here. `ended` means a page has already refused them.
    const { data: live, error } = await supabase.auth.getUser();
    if (live?.user && !request.nextUrl.searchParams.has("ended")) {
      const url = request.nextUrl.clone();
      url.pathname = "/home"; url.search = "";
      return NextResponse.redirect(url);
    }
    // Only a clear "no such session" ends it. If the check itself failed, just show the form.
    if (error && (error.status === 401 || error.status === 403)) {
      for (const { name } of request.cookies.getAll()) if (/^sb-.*-auth-token/.test(name)) response.cookies.set(name, "", { path: "/", maxAge: 0 });
    }
  }

  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|svg|webp|ico|woff2?)$).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }],
    },
  ],
};
