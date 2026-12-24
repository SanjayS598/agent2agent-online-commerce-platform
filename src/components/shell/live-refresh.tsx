"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * Subscribes to the user's realtime streams (RLS-filtered by Supabase) and re-renders the
 * current server view, debounced. Urgent notifications also surface as toasts.
 */
export function LiveRefresh({ userId }: { userId: string }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const sb = supabaseBrowser();
    const refresh = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => router.refresh(), 450); };
    const ch = sb.channel(`user:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (p: { new: Record<string, unknown> }) => {
        const n = p.new as unknown as { priority: string; title: string; body: string; link: string | null };
        if (n.priority !== "info") toast(n.title, { description: n.body, action: n.link ? { label: "View", onClick: () => router.push(n.link!) } : undefined });
        refresh();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "approvals", filter: `user_id=eq.${userId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_events", filter: `user_id=eq.${userId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "missions", filter: `user_id=eq.${userId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "negotiations" }, refresh)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "negotiation_messages" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, refresh)
      .subscribe();
    // Fallback for networks that block websockets.
    const poll = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 20000);
    return () => { sb.removeChannel(ch); clearInterval(poll); if (timer.current) clearTimeout(timer.current); };
  }, [userId, router]);
  return null;
}
