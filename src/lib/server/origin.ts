import "server-only";
import type { NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";

/**
 * The origin the browser actually used. Behind Docker port mapping or a reverse proxy,
 * req.nextUrl reflects the server's internal address (e.g. :3000), not the public one.
 */
export function publicOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || req.nextUrl.protocol.replace(":", "");
  return host ? `${proto}://${host}` : req.nextUrl.origin;
}

/** Origin header must match the host the browser addressed (standard CSRF check), or the configured app URL. */
export function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) { const site = req.headers.get("sec-fetch-site"); return site === "same-origin" || site === null; }
  return new Set([new URL(publicEnv.appUrl).origin, publicOrigin(req), req.nextUrl.origin]).has(origin);
}
