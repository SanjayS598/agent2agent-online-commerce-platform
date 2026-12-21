import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z, ZodError } from "zod";
import { isSameOrigin } from "./origin";
import { db } from "@/lib/supabase/admin";
import { publicEnv, serverEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { safeEqual } from "@/lib/security/crypto";
import { authenticateApiKey, getSessionUser, type Scope, type SessionUser } from "./auth";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const bad = (message: string, code = "bad_request", details?: unknown) => new HttpError(400, code, message, details);
export const notFound = (what = "Resource") => new HttpError(404, "not_found", `${what} not found`);
export const forbidden = (message = "You don't have access to this") => new HttpError(403, "forbidden", message);
export const conflict = (message: string, code = "conflict") => new HttpError(409, code, message);

type AuthMode = "user" | "admin" | "public" | "cron" | "user_or_key";
export interface Ctx<B> {
  req: NextRequest;
  body: B;
  params: Record<string, string>;
  user: SessionUser | null;
  /** The acting user id (session user or API-key owner). */
  userId: string;
  via: "session" | "api_key" | "none" | "cron";
  scopes: Scope[] | null;
  ip: string;
}

interface Opts<S extends z.ZodType | undefined> {
  auth?: AuthMode;
  /** Required scope when called with an API key. */
  scope?: Scope;
  body?: S;
  /** [max, windowSeconds] — keyed by user (or IP for public). */
  rate?: [number, number];
  /** Honour an `Idempotency-Key` header (replays the first response). */
  idempotent?: boolean;
}

const clientIp = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";

/** Same-origin check for cookie-authenticated mutations (defence in depth on top of SameSite=Lax). */
const sameOrigin = isSameOrigin;

export async function rateLimit(key: string, max: number, windowSec: number) {
  const { data, error } = await db().rpc("rate_limit_hit", { p_key: key, p_window_seconds: windowSec, p_max: max });
  if (error) { log.warn("rate limit check failed (fail-open for availability)", { key, error: error.message }); return; }
  if (data === false) throw new HttpError(429, "rate_limited", "Too many requests — slow down and try again shortly.");
}

export function route<S extends z.ZodType | undefined = undefined>(
  opts: Opts<S>,
  handler: (ctx: Ctx<S extends z.ZodType ? z.infer<S> : undefined>) => Promise<unknown>,
) {
  return async (req: NextRequest, context: { params: Promise<Record<string, string>> }) => {
    const requestId = crypto.randomUUID().slice(0, 8);
    const t0 = Date.now();
    try {
      const params = context?.params ? await context.params : {};
      const ip = clientIp(req);
      const mode = opts.auth ?? "user";
      let user: SessionUser | null = null;
      let userId = "";
      let via: Ctx<unknown>["via"] = "none";
      let scopes: Scope[] | null = null;

      if (mode === "cron") {
        const tok = req.headers.get("authorization")?.replace(/^Bearer\s+/, "") ?? "";
        if (!tok || !safeEqual(tok, serverEnv.cronSecret)) throw new HttpError(401, "unauthorized", "Invalid cron credentials");
        via = "cron";
      } else if (mode !== "public") {
        const key = mode === "user_or_key" ? await authenticateApiKey(req.headers.get("authorization")) : null;
        if (key) {
          if (opts.scope && !key.scopes.includes(opts.scope)) throw new HttpError(403, "insufficient_scope", `This key lacks the '${opts.scope}' scope`);
          userId = key.userId; via = "api_key"; scopes = key.scopes;
        } else {
          user = await getSessionUser();
          if (!user) throw new HttpError(401, "unauthorized", "Sign in to continue");
          if (user.suspended) throw new HttpError(403, "suspended", "This account is suspended");
          if (mode === "admin" && user.role !== "admin" && user.role !== "support") throw forbidden();
          if (req.method !== "GET" && req.method !== "HEAD" && !sameOrigin(req)) throw new HttpError(403, "bad_origin", "Cross-origin request rejected");
          userId = user.id; via = "session";
        }
      } else if (req.method !== "GET" && !sameOrigin(req)) {
        throw new HttpError(403, "bad_origin", "Cross-origin request rejected");
      }

      const [max, win] = opts.rate ?? (req.method === "GET" ? [240, 60] : [90, 60]);
      await rateLimit(`${req.nextUrl.pathname.split("/").slice(0, 4).join("/")}:${req.method}:${userId || ip}`, max, win);

      let body: unknown = undefined;
      if (opts.body) {
        let raw: unknown = {};
        if (req.method === "GET") raw = Object.fromEntries(req.nextUrl.searchParams);
        else {
          const text = await req.text();
          if (text.length > 1_000_000) throw new HttpError(413, "too_large", "Request body too large");
          try { raw = text ? JSON.parse(text) : {}; } catch { throw bad("Malformed JSON body"); }
        }
        body = opts.body.parse(raw);
      }

      let idemKey: string | null = null;
      if (opts.idempotent && req.method !== "GET") {
        const k = req.headers.get("idempotency-key");
        if (k) {
          if (!/^[\w-]{8,100}$/.test(k)) throw bad("Invalid Idempotency-Key");
          idemKey = `${userId}:${req.nextUrl.pathname}:${k}`;
          const { data: prev } = await db().from("idempotency_keys").select("response").eq("key", idemKey).maybeSingle();
          if (prev?.response) return NextResponse.json(prev.response, { headers: { "idempotent-replay": "true", "x-request-id": requestId } });
        }
      }

      const result = await handler({ req, body: body as never, params, user, userId, via, scopes, ip });
      if (result instanceof Response) return result;
      const payload = result ?? { ok: true };
      if (idemKey) await db().from("idempotency_keys").upsert({ key: idemKey, user_id: userId || null, response: payload as object });
      return NextResponse.json(payload, { headers: { "x-request-id": requestId, "cache-control": "no-store" } });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      if (e instanceof ZodError) {
        return NextResponse.json({ error: { code: "validation_failed", message: e.issues[0]?.message ?? "Invalid input", issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } }, { status: 400, headers: { "x-request-id": requestId } });
      }
      if (e instanceof HttpError) {
        return NextResponse.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status, headers: { "x-request-id": requestId } });
      }
      if (typeof err.status === "number" && err.status >= 400 && err.status < 500) {
        return NextResponse.json({ error: { code: err.code ?? "bad_request", message: err.message } }, { status: err.status, headers: { "x-request-id": requestId } });
      }
      // Redirects thrown by next/navigation must propagate.
      if ((err as { digest?: string }).digest?.startsWith?.("NEXT_REDIRECT")) throw e;
      log.error("request failed", { requestId, path: req.nextUrl.pathname, method: req.method, ms: Date.now() - t0, error: err.message, stack: err.stack?.split("\n").slice(0, 4).join(" | ") });
      return NextResponse.json({ error: { code: "internal", message: "Something went wrong on our side. It's been logged.", requestId } }, { status: 500, headers: { "x-request-id": requestId } });
    }
  };
}

/** Zod helpers shared by routes. */
export const zId = z.string().uuid();
export const zCents = z.number().int().min(0).max(100_000_00);
export const zMoneyCents = z.number().int().min(100).max(100_000_00);
export const zText = (max = 2000) => z.string().trim().max(max);
