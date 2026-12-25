"use client";
import { api } from "./api";
import { supabaseBrowser } from "@/lib/supabase/browser";

/**
 * Redraws a photo before it leaves the device. Phones write the place a photo was taken into the file, which for a
 * seller is usually home; a redrawn copy carries only the pixels. A photo the browser can't redraw is refused, never sent as is.
 */
export async function cleanPhoto(f: File): Promise<File> {
  if (!f.type.startsWith("image/")) return f;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f); } catch { throw new Error(`Your browser can't open ${f.name}. Save it as a JPEG and try again.`); }
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error(`Couldn't prepare ${f.name}. Try another photo.`);
  return new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

/** Uploads to the caller's private media folder through a one-time signed URL. Returns the storage path. */
export const uploadMedia = (original: File) => send(original, false);
/** The same, for callers that show or retry errors themselves. */
export const uploadQuietly = (original: File) => send(original, true);
async function send(original: File, quiet: boolean): Promise<string> {
  const f = await cleanPhoto(original);
  if (f.size > 15 * 1024 * 1024) throw new Error(`${f.name} is over 15 MB`);
  const { path, token } = await api<{ path: string; token: string }>("/api/uploads", { quiet, body: { contentType: f.type, size: f.size } });
  const { error } = await supabaseBrowser().storage.from("media").uploadToSignedUrl(path, token, f, { contentType: f.type });
  if (error) throw error;
  return path;
}
