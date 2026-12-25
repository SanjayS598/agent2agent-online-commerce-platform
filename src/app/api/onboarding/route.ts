import { z } from "zod";
import { route, zText, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { agentFor } from "@/lib/domain/missions";
import { setAutonomy, updatePermissions } from "@/lib/domain/account";
import { logActivity } from "@/lib/domain/activity";
import { STATE_CENTROIDS } from "@/lib/geo";
import { pointOf } from "@/lib/places";
import { CATALOG_BY_KEY, CATEGORY_BY_SLUG } from "@/lib/catalog";

const money = z.number().int().min(0).max(5_000_000);
const Body = z.discriminatedUnion("step", [
  z.object({ step: z.literal(1), displayName: zText(60).min(1), city: zText(80).min(2), region: z.string().length(2).toUpperCase(), postalCode: z.string().regex(/^\d{5}$/), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish() }),
  z.object({ step: z.literal(2), goals: z.array(z.enum(["buy", "sell", "trade", "browse"])).min(1).max(4), priceBand: z.enum(["under_100", "100_500", "500_plus"]) }),
  z.object({ step: z.literal(3), categories: z.array(z.string().refine((c) => !!CATEGORY_BY_SLUG[c])).max(12), brands: z.array(zText(40)).max(20).default([]), interests: zText(400).optional() }),
  z.object({ step: z.literal(4), likedProducts: z.array(z.string().refine((k) => !!CATALOG_BY_KEY[k])).max(40).default([]) }),
  z.object({ step: z.literal(5), autonomy: z.enum(["scout", "negotiate", "autonomous"]), maxPerTransactionCents: money, monthlyLimitCents: money, autoPurchase: z.boolean(), autoSale: z.boolean(), negotiationStyle: z.enum(["quick", "balanced", "patient"]).default("balanced") }),
  z.object({ step: z.literal(6) }),
  z.object({ step: z.literal(7), localPreference: z.enum(["local", "shipped", "either"]), pickupRadiusMiles: z.number().int().min(1).max(200), carriers: z.array(z.enum(["USPS", "UPS", "FedEx", "DHL"])).max(4).default([]) }),
  z.object({ step: z.literal(8) }),
]);
const LAST = 8;

export const POST = route({ body: Body }, async ({ userId, body, user, ip }) => {
  if (user!.onboarded && body.step !== LAST) throw forbidden("Onboarding is already complete — use Settings.");
  const agent = await agentFor(userId);
  switch (body.step) {
    case 1: {
      const [lat, lng] = body.lat != null && body.lng != null ? [Math.round(body.lat * 100) / 100, Math.round(body.lng * 100) / 100] : pointOf({ lat: null, lng: null, city: body.city, region: body.region, postal_code: body.postalCode }) ?? STATE_CENTROIDS[body.region] ?? [null, null];
      await db().from("profiles").update({ display_name: body.displayName, city: body.city, region: body.region, postal_code: body.postalCode, lat, lng }).eq("id", userId);
      await db().from("agents").update({ name: `${body.displayName.split(" ")[0]}'s agent` }).eq("id", agent.id);
      break;
    }
    case 2: {
      const rows = [...body.goals.map((v) => ({ kind: "goal", value: v })), { kind: "price_band", value: body.priceBand }];
      await db().from("agent_preferences").delete().eq("user_id", userId).in("kind", ["goal", "price_band"]);
      await db().from("agent_preferences").insert(rows.map((r) => ({ ...r, user_id: userId, agent_id: agent.id, source: "declared" })));
      break;
    }
    case 3: {
      const rows = [...body.categories.map((v) => ({ kind: "category", value: v })), ...body.brands.map((v) => ({ kind: "brand", value: v })), ...(body.interests ? [{ kind: "interest", value: body.interests }] : [])];
      if (rows.length) await db().from("agent_preferences").upsert(rows.map((r) => ({ ...r, user_id: userId, agent_id: agent.id, source: "declared" })), { onConflict: "user_id,kind,value" });
      break;
    }
    case 4: {
      if (body.likedProducts.length) await db().from("agent_preferences").upsert(body.likedProducts.map((v) => ({ kind: "liked_product", value: v, user_id: userId, agent_id: agent.id, source: "declared" })), { onConflict: "user_id,kind,value" });
      break;
    }
    case 5: {
      // First-time setup by the freshly authenticated owner; later increases require step-up re-auth in Settings.
      await setAutonomy(userId, body.autonomy);
      const { data: p } = await db().from("agent_permissions").select("version").eq("user_id", userId).single();
      const monthly = Math.max(body.monthlyLimitCents, body.maxPerTransactionCents);
      await updatePermissions(userId, {
        max_per_transaction_cents: body.maxPerTransactionCents, daily_limit_cents: Math.min(monthly, Math.max(body.maxPerTransactionCents, Math.round(monthly / 3))),
        weekly_limit_cents: Math.min(monthly, Math.max(body.maxPerTransactionCents, Math.round(monthly / 1.6))), monthly_limit_cents: monthly,
        auto_purchase_enabled: body.autonomy === "autonomous" && body.autoPurchase, auto_sale_enabled: body.autonomy === "autonomous" && body.autoSale,
      }, p!.version, { actor: "user", ip, reason: "Onboarding" });
      await db().from("agent_preferences").upsert({ user_id: userId, agent_id: agent.id, kind: "negotiation", value: `Negotiation style: ${body.negotiationStyle}`, source: "declared" }, { onConflict: "user_id,kind,value" });
      break;
    }
    case 7:
      await db().from("fulfillment_preferences").update({ local_preference: body.localPreference, pickup_radius_miles: body.pickupRadiusMiles, preferred_carriers: body.carriers }).eq("user_id", userId);
      break;
    case 8:
      await db().from("profiles").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", userId).is("onboarding_completed_at", null);
      await logActivity({ userId, agentId: agent.id, type: "agent.ready", title: `${agent.name} is ready`, detail: "Tell your agent what you want to buy or sell. Your agent works while you're away.", tone: "positive" });
      break;
  }
  const { data: prof } = await db().from("profiles").select("onboarding_step").eq("id", userId).single();
  if ((prof?.onboarding_step ?? 0) < body.step) await db().from("profiles").update({ onboarding_step: body.step }).eq("id", userId);
  return { ok: true, step: body.step };
});
