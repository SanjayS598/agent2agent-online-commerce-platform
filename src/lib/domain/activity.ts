import "server-only";
import { db, must } from "@/lib/supabase/admin";

export type Tone = "neutral" | "positive" | "attention" | "negative";

/** Agent activity feed + audit trail entry (visible to the owner only). */
export async function logActivity(e: {
  userId: string; agentId?: string | null; type: string; title: string; detail?: string;
  tone?: Tone; refs?: Record<string, unknown>; reasoning?: string;
}) {
  must(await db().from("agent_events").insert({
    user_id: e.userId, agent_id: e.agentId ?? null, type: e.type, title: e.title, detail: e.detail ?? null,
    tone: e.tone ?? "neutral", refs: e.refs ?? {}, private_reasoning: e.reasoning ?? null,
  }), "logActivity");
}

export type Priority = "action" | "important" | "info";

export type Category = "action" | "important" | "opportunity" | "activity";
/**
 * User-facing notification. Related notifications share a group_key so repeated
 * informational updates collapse into one (consolidation, not spam).
 * `category` decides where it appears in the approval center; delivery by email or push follows the person's settings.
 */
export async function notify(n: { userId: string; priority: Priority; category?: Category; title: string; body?: string; link?: string; groupKey?: string }) {
  const category: Category = n.category ?? (n.priority === "action" ? "action" : n.priority === "important" ? "important" : "activity");
  if (n.groupKey && n.priority === "info") {
    const existing = await db().from("notifications").select("id").eq("user_id", n.userId).eq("group_key", n.groupKey).is("read_at", null).limit(1).maybeSingle();
    if (existing.data) {
      must(await db().from("notifications").update({ title: n.title, body: n.body ?? "", link: n.link ?? null, category, created_at: new Date().toISOString() }).eq("id", existing.data.id), "notify.update");
      return;
    }
  }
  must(await db().from("notifications").insert({
    user_id: n.userId, priority: n.priority, category, title: n.title, body: n.body ?? "", link: n.link ?? null, group_key: n.groupKey ?? null,
  }), "notify");
}
