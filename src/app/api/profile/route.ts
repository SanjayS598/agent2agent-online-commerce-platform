import { z } from "zod";
import { route, zText, bad, conflict } from "@/lib/server/http";
import { STATE_CENTROIDS } from "@/lib/geo";
import { pointOf } from "@/lib/places";
import { db } from "@/lib/supabase/admin";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const PATCH = route({
  body: z.object({
    displayName: zText(60).min(1).optional(),
    bio: zText(300).nullish(),
    handle: z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,24}$/, "Usernames are 3 to 24 letters, numbers, dots or underscores.").optional(),
    avatarPath: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/).nullish(), city: zText(80).nullish(), region: zText(40).nullish(), postalCode: zText(12).nullish(),
    lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), theme: z.enum(["light", "dark", "system"]).optional(),
    notifications: z.object({ email_digest: z.enum(["off", "daily", "weekly"]), push: z.boolean(), quiet_hours: z.object({ enabled: z.boolean(), start: hhmm, end: hhmm }), immediate: z.array(z.enum(["action", "important", "info"])).max(3), timezone: z.string().max(60).optional() }).optional(),
    autoAddPurchases: z.boolean().optional(),
    fulfillment: z.object({ preferred_carriers: z.array(z.enum(["USPS", "UPS", "FedEx", "DHL"])).max(4), delivery_speed: z.enum(["economy", "standard", "express"]), local_preference: z.enum(["local", "shipped", "either"]), pickup_radius_miles: z.number().int().min(1).max(200), max_shipping_cents: z.number().int().min(0).max(100000), packaging_notes: zText(300).nullish() }).partial().optional(),
  }),
}, async ({ userId, body }) => {
  const p: Record<string, unknown> = {};
  if (body.displayName !== undefined) p.display_name = body.displayName;
  if (body.bio !== undefined) p.bio = body.bio?.trim() || null;
  if (body.handle !== undefined) {
    const { data: taken } = await db().from("profiles").select("id").eq("handle", body.handle).neq("id", userId).maybeSingle();
    if (taken) throw conflict("That username is taken.", "handle_taken");
    p.handle = body.handle;
  }
  let oldAvatar: string | null = null;
  if (body.avatarPath !== undefined) {
    // Only files the caller uploaded to their own folder.
    if (body.avatarPath && !body.avatarPath.startsWith(`${userId}/`)) throw bad("That photo isn't yours.");
    const { data: cur } = await db().from("profiles").select("avatar_path").eq("id", userId).single();
    oldAvatar = cur?.avatar_path ?? null;
    p.avatar_path = body.avatarPath ?? null;
  }
  // Moved without sharing a precise location: use the middle of the ZIP or town, or failing that the state.
  if (body.lat === undefined && (body.region || body.city || body.postalCode)) {
    const { data: was } = await db().from("profiles").select("city, region, postal_code").eq("id", userId).single();
    const now = { city: body.city ?? was?.city, region: body.region ?? was?.region, postal_code: body.postalCode ?? was?.postal_code };
    const c = now.city !== was?.city || now.region !== was?.region || now.postal_code !== was?.postal_code ? pointOf({ lat: null, lng: null, ...now }) ?? STATE_CENTROIDS[now.region ?? ""] : null;
    if (c) { p.lat = c[0]; p.lng = c[1]; }
  }
  for (const [k, col] of [["city", "city"], ["region", "region"], ["postalCode", "postal_code"], ["lat", "lat"], ["lng", "lng"], ["theme", "theme"]] as const) if (body[k] !== undefined) p[col] = body[k];
  if (body.autoAddPurchases !== undefined) p.auto_add_purchases = body.autoAddPurchases;
  if (body.notifications) p.notification_prefs = body.notifications;
  if (Object.keys(p).length) {
    const { error } = await db().from("profiles").update(p).eq("id", userId);
    if (error?.code === "23505") throw conflict("That username is taken.", "handle_taken");
    if (error) throw error;
  }
  if (oldAvatar && oldAvatar !== body.avatarPath) await db().storage.from("media").remove([oldAvatar]).catch(() => {});
  if (body.fulfillment && Object.keys(body.fulfillment).length) await db().from("fulfillment_preferences").update({ ...body.fulfillment, updated_at: new Date().toISOString() }).eq("user_id", userId);
  return { ok: true };
});
