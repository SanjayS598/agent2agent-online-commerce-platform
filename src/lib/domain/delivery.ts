import "server-only";
import { db } from "@/lib/supabase/admin";
import { publicEnv, serverEnv } from "@/lib/env";
import { log } from "@/lib/log";

/** Email and push. Both stay off until their credentials exist; in-app notifications never depend on them. */
export const emailEnabled = () => !!(serverEnv.resendApiKey && serverEnv.emailFrom);
export const pushEnabled = () => !!(serverEnv.vapidPublicKey && serverEnv.vapidPrivateKey && serverEnv.vapidSubject);

interface Prefs { email_digest?: "off" | "daily" | "weekly"; push?: boolean; quiet_hours?: { enabled: boolean; start: string; end: string }; immediate?: string[]; timezone?: string }
interface Note { id: string; user_id: string; priority: string; category: string; title: string; body: string; link: string | null; created_at: string; emailed_at: string | null; pushed_at: string | null }

export function inQuietHours(q: Prefs["quiet_hours"], now: Date, timeZone = "America/New_York") {
  if (!q?.enabled) return false;
  let t: string;
  try { t = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(now); } catch { return false; }
  return q.start <= q.end ? t >= q.start && t < q.end : t >= q.start || t < q.end;
}
export const digestDue = (freq: string | undefined, last: string | null, now = Date.now()) => freq !== "off" && !!freq && (!last || now - new Date(last).getTime() >= (freq === "weekly" ? 7 : 1) * 864e5 - 3600e3);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function html(heading: string, notes: Note[]) {
  const rows = notes.map((n) => `<tr><td style="padding:14px 0;border-top:1px solid #e5e7ee"><a href="${esc(publicEnv.appUrl + (n.link?.startsWith("/") ? n.link : "/home"))}" style="color:#05070f;font-weight:700;text-decoration:none">${esc(n.title)}</a><div style="color:#4a5068;margin-top:4px">${esc(n.body)}</div></td></tr>`).join("");
  return `<div style="font-family:Archivo,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#05070f;max-width:560px;margin:auto;padding:24px"><h1 style="font-size:24px;margin:0 0 16px">${esc(heading)}</h1><table width="100%" cellspacing="0" cellpadding="0">${rows}</table><p style="color:#4a5068;font-size:13px;margin-top:24px">Change what we email you in <a href="${esc(publicEnv.appUrl)}/settings?tab=notifications" style="color:#2b44ff">notification settings</a>.</p></div>`;
}
async function sendEmail(to: string, subject: string, body: string, key: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${serverEnv.resendApiKey}`, "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ from: serverEnv.emailFrom, to, subject, html: body }) });
  if (!r.ok) throw new Error(`email failed (${r.status})`);
}

export async function deliverNotifications() {
  if (!emailEnabled() && !pushEnabled()) return;
  const { data } = await db().from("notifications").select("id, user_id, priority, category, title, body, link, created_at, emailed_at, pushed_at").is("read_at", null).gte("created_at", new Date(Date.now() - 2 * 864e5).toISOString()).order("created_at").limit(500);
  const byUser = new Map<string, Note[]>();
  for (const n of (data ?? []) as Note[]) byUser.set(n.user_id, [...(byUser.get(n.user_id) ?? []), n]);
  for (const [userId, notes] of byUser) {
    const { data: p } = await db().from("profiles").select("notification_prefs, last_digest_at, is_seeded, suspended_at").eq("id", userId).single();
    if (!p || p.is_seeded || p.suspended_at) continue;
    const prefs = (p.notification_prefs ?? {}) as Prefs;
    if (inQuietHours(prefs.quiet_hours, new Date(), prefs.timezone)) continue;
    const now = notes.filter((n) => (prefs.immediate ?? ["action"]).includes(n.priority));
    if (pushEnabled() && prefs.push) for (const n of now.filter((x) => !x.pushed_at)) await push(userId, n);
    if (!emailEnabled()) continue;
    const urgent = now.filter((n) => !n.emailed_at), digest = digestDue(prefs.email_digest, p.last_digest_at) ? notes.filter((n) => !n.emailed_at && !now.includes(n)) : [];
    if (!urgent.length && !digest.length) continue;
    const email = (await db().auth.admin.getUserById(userId)).data.user?.email;
    if (!email || email.endsWith(".local")) continue;
    for (const [group, subject, heading] of [[urgent, urgent[0]?.title, "Your agent needs you"], [digest, "Your agent's update", "What your agent has been doing"]] as const) {
      if (!group.length) continue;
      try {
        await sendEmail(email, group.length > 1 && group === urgent ? `${group.length} things need you` : subject!, html(heading, group as Note[]), `n:${group[0].id}:${group.length}`);
        await db().from("notifications").update({ emailed_at: new Date().toISOString() }).in("id", group.map((n) => n.id));
        if (group === digest) await db().from("profiles").update({ last_digest_at: new Date().toISOString() }).eq("id", userId);
      } catch (e) { log.warn("email delivery failed", { error: (e as Error).message }); }
    }
  }
}

async function push(userId: string, n: Note) {
  const { data: subs } = await db().from("push_subscriptions").select("*").eq("user_id", userId);
  if (!subs?.length) return;
  const mod = await import("web-push");
  const webpush = mod.default ?? mod; // CommonJS: bundlers and plain Node expose it differently
  webpush.setVapidDetails(serverEnv.vapidSubject!, serverEnv.vapidPublicKey!, serverEnv.vapidPrivateKey!);
  for (const s of subs) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: n.title, body: n.body, link: n.link ?? "/home" }), { TTL: 86400, timeout: 8000 }); }
    catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db().from("push_subscriptions").delete().eq("id", s.id);
      else log.warn("push failed", { code });
    }
  }
  await db().from("notifications").update({ pushed_at: new Date().toISOString() }).eq("id", n.id);
}
