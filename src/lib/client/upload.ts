"use client";
import { api } from "./api";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** Uploads to the caller's private media folder through a one-time signed URL. Returns the storage path. */
export async function uploadMedia(f: File): Promise<string> {
  if (f.size > 15 * 1024 * 1024) throw new Error(`${f.name} is over 15 MB`);
  const { path, token } = await api<{ path: string; token: string }>("/api/uploads", { body: { contentType: f.type, size: f.size } });
  const { error } = await supabaseBrowser().storage.from("media").uploadToSignedUrl(path, token, f, { contentType: f.type });
  if (error) throw error;
  return path;
}
