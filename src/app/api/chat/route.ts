import { z } from "zod";
import { route, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { handleChat } from "@/lib/agent/chat";

export const GET = route({ body: z.object({ thread: z.string().max(40).default("main"), before: z.string().max(40).optional() }) }, async ({ userId, body }) => {
  let q = db().from("chat_messages").select("id, role, content, attachments, cards, created_at").eq("user_id", userId).eq("thread", body.thread).order("created_at", { ascending: false }).limit(60);
  if (body.before) q = q.lt("created_at", body.before);
  const { data } = await q;
  return { messages: (data ?? []).reverse() };
});

export const POST = route({
  rate: [30, 60],
  body: z.object({
    text: z.string().trim().max(4000).default(""),
    thread: z.string().max(40).default("main"),
    attachments: z.array(z.object({ storagePath: z.string().max(300), mediaType: z.string().max(60) })).max(8).default([]),
  }).refine((b) => b.text.length > 0 || b.attachments.length > 0, "Say something or attach a photo"),
}, async ({ userId, body }) => {
  for (const a of body.attachments) if (!a.storagePath.startsWith(`${userId}/`)) throw forbidden("Attachment not yours");
  return { reply: await handleChat(userId, body.text, body.attachments, body.thread) };
});
