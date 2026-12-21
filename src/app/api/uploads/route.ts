import { z } from "zod";
import { route, bad } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "video/mp4": "mp4", "video/quicktime": "mov" };

/** One-time signed upload URL scoped to the caller's own folder in the private media bucket. */
export const POST = route({ rate: [40, 60], body: z.object({ contentType: z.string().max(60), size: z.number().int().positive().max(15 * 1024 * 1024) }) }, async ({ userId, body }) => {
  const ext = TYPES[body.contentType];
  if (!ext) throw bad("Unsupported file type. Use JPEG, PNG, WebP, HEIC, MP4 or MOV.", "unsupported_type");
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { data, error } = await db().storage.from("media").createSignedUploadUrl(path);
  if (error) throw error;
  return { path, token: data.token };
});
