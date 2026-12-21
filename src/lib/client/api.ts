"use client";
import { toast } from "sonner";

export class ApiError extends Error { constructor(public status: number, public code: string, message: string, public issues?: { path: string; message: string }[]) { super(message); } }

/** JSON fetch against our API. Mutations carry an Idempotency-Key so a double click never double-acts. */
export async function api<T = Record<string, unknown>>(path: string, opts: { method?: string; body?: unknown; quiet?: boolean; idempotencyKey?: string } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (method !== "GET") headers["idempotency-key"] = opts.idempotencyKey ?? crypto.randomUUID();
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, credentials: "same-origin" });
  } catch {
    const e = new ApiError(0, "network", "You're offline or the server can't be reached. Try again.");
    if (!opts.quiet) toast.error(e.message);
    throw e;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = json?.error ?? {};
    const e = new ApiError(res.status, err.code ?? "error", err.message ?? "Something went wrong.", err.issues);
    if (res.status === 401 && err.code === "unauthorized") { window.location.href = `/login?next=${encodeURIComponent(location.pathname)}`; }
    if (!opts.quiet && !(err.code === "reauth_required")) toast.error(e.message);
    throw e;
  }
  return json as T;
}

export const usd = (cents: number | null | undefined, opts: { cents?: boolean } = {}) =>
  cents == null ? "—" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: opts.cents || cents % 100 ? 2 : 0, maximumFractionDigits: opts.cents || cents % 100 ? 2 : 0 });

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
