import { z } from "zod";
import { route, zText } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const PATCH = route({
  body: z.object({
    displayName: zText(60).min(1).optional(), city: zText(80).nullish(), region: zText(40).nullish(), postalCode: zText(12).nullish(),
    lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), theme: z.enum(["light", "dark", "system"]).optional(),
    notifications: z.object({ email_digest: z.enum(["off", "daily", "weekly"]), push: z.boolean(), quiet_hours: z.object({ enabled: z.boolean(), start: hhmm, end: hhmm }), immediate: z.array(z.enum(["action", "important", "info"])).max(3) }).optional(),
    fulfillment: z.object({ preferred_carriers: z.array(z.enum(["USPS", "UPS", "FedEx", "DHL"])).max(4), delivery_speed: z.enum(["economy", "standard", "express"]), local_preference: z.enum(["local", "shipped", "either"]), pickup_radius_miles: z.number().int().min(1).max(200), max_shipping_cents: z.number().int().min(0).max(100000), packaging_notes: zText(300).nullish() }).partial().optional(),
  }),
}, async ({ userId, body }) => {
  const p: Record<string, unknown> = {};
  if (body.displayName !== undefined) p.display_name = body.displayName;
  for (const [k, col] of [["city", "city"], ["region", "region"], ["postalCode", "postal_code"], ["lat", "lat"], ["lng", "lng"], ["theme", "theme"]] as const) if (body[k] !== undefined) p[col] = body[k];
  if (body.notifications) p.notification_prefs = body.notifications;
  if (Object.keys(p).length) await db().from("profiles").update(p).eq("id", userId);
  if (body.fulfillment && Object.keys(body.fulfillment).length) await db().from("fulfillment_preferences").update({ ...body.fulfillment, updated_at: new Date().toISOString() }).eq("user_id", userId);
  return { ok: true };
});
