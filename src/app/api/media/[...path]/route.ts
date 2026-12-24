import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/server/auth";

/**
 * Serves private media. Owners always have access; anyone may view media attached to a published
 * listing. Everything else 404s (no existence oracle). Redirects to a short-lived signed URL.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const path = (await ctx.params).path.join("/");
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|heic|heif|mp4|mov)$/.test(path)) return new NextResponse(null, { status: 404 });
  const user = await getSessionUser();
  let allowed = !!user && path.startsWith(`${user.id}/`);
  if (!allowed) {
    // Profile photos are public, like on any marketplace.
    const { data: prof } = await db().from("profiles").select("id").eq("avatar_path", path).is("deleted_at", null).limit(1).maybeSingle();
    allowed = !!prof;
  }
  if (!allowed) {
    const { data: media } = await db().from("inventory_media").select("item_id").eq("storage_path", path).limit(1).maybeSingle();
    if (media) {
      const { data: l } = await db().from("listings").select("id").eq("item_id", media.item_id).in("status", ["active", "reserved", "sold"]).limit(1);
      allowed = !!l?.length;
    }
  }
  if (!allowed) return new NextResponse(null, { status: 404 });
  const { data, error } = await db().storage.from("media").createSignedUrl(path, 3600);
  if (error || !data) return new NextResponse(null, { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "private, max-age=1800" } });
}
