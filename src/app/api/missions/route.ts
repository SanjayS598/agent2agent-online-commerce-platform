import { z } from "zod";
import { route, zMoneyCents, zText, forbidden } from "@/lib/server/http";
import { agentFor, createBulkSale, createBuyMission, createUpgradeMission } from "@/lib/domain/missions";
import { createTradeMission } from "@/lib/domain/trading";
import { verifyPassword } from "@/lib/server/stepup";
import { CATALOG_BY_KEY } from "@/lib/catalog";
import { zPlace } from "@/lib/server/place";

const Specs = z.record(z.string().max(40), z.union([z.string().max(80), z.number()]));
const zNames = z.array(zText(60).min(1)).max(8);
const Buy = z.object({
  kind: z.literal("buy"), title: zText(120).min(2), query: zText(300).optional(), productKey: z.string().max(60).nullish(), category: z.string().max(40).nullish(),
  maxTotalCents: zMoneyCents, targetCents: zMoneyCents.nullish(), minCondition: z.enum(["new", "like_new", "good", "fair"]).optional(),
  delivery: z.enum(["ship", "pickup", "either"]).optional(), radiusMiles: z.number().int().min(1).max(500).nullish(), near: zPlace.nullish(), expiresAt: z.string().datetime().nullish(),
  autonomy: z.enum(["scout", "negotiate", "autonomous"]).nullish(), password: z.string().max(200).optional(), strategy: z.enum(["quick", "balanced", "patient", "aggressive", "deadline", "fixed"]).optional(),
  requiredSpecs: Specs.optional(), preferredSpecs: Specs.optional(), instruction: zText(1000).optional(), brands: zNames.optional(), alternatives: zNames.optional(),
  minSellerReputation: z.number().min(0).max(5).optional(), returnsRequired: z.boolean().optional(), shareIndicativeBudget: z.boolean().optional(),
});
const Upgrade = z.object({
  kind: z.literal("upgrade"), currentItemId: z.string().uuid().nullish(), currentTitle: zText(120).min(2), currentProductKey: z.string().max(60).nullish(), targetTitle: zText(120).min(2), targetProductKey: z.string().max(60).nullish(),
  maxNetCents: zMoneyCents, maxUpfrontCents: zMoneyCents.nullish(), requireReplacementFirst: z.boolean().default(true), allowUncertainProceeds: z.boolean().default(false), alternatives: zNames.optional(),
});
const Trade = z.object({ kind: z.literal("trade"), giveItemId: z.string().uuid(), wantTitle: zText(120).min(2), wantProductKey: z.string().max(60).nullish(), maxCashCents: z.number().int().min(0).max(1_000_000), instruction: zText(500).optional() });
const Bulk = z.object({ kind: z.literal("liquidate"), listingIds: z.array(z.string().uuid()).min(1).max(50), deadlineAt: z.string().datetime(), minTotalCents: zMoneyCents.nullish(), allowAutoReduce: z.boolean().default(false), maxReductionPct: z.number().int().min(1).max(60).default(25), title: zText(120).optional() });

export const MissionBody = z.discriminatedUnion("kind", [Buy, Upgrade, Trade, Bulk]);
const RANK = { scout: 0, negotiate: 1, autonomous: 2 } as const;

export const POST = route({ auth: "user_or_key", scope: "missions:write", idempotent: true, body: MissionBody }, async ({ user, userId, body, via }) => {
  if (via === "api_key" && body.kind === "buy" && body.autonomy && body.autonomy !== "scout") throw forbidden("External agents can't raise autonomy for a mission.");
  // Allowing an external agent to rely on money that hasn't arrived, or to group listings for sale, is the owner's call.
  if (via === "api_key" && (body.kind === "liquidate" || (body.kind === "upgrade" && body.allowUncertainProceeds))) throw forbidden("Set this up in the app.");
  switch (body.kind) {
    case "buy": {
      const p = body.productKey ? CATALOG_BY_KEY[body.productKey] : undefined;
      let consent = false;
      if (body.autonomy && RANK[body.autonomy] > RANK[(await agentFor(userId)).autonomy_mode]) { await verifyPassword(userId, user!.email, body.password); consent = true; }
      const { password: _p, ...spec } = body;
      const { mission } = await createBuyMission(userId, { ...spec, autonomyConsent: consent, productKey: p ? p.key : null, query: body.query ?? body.title });
      return { missionId: mission.id };
    }
    case "upgrade": { const r = await createUpgradeMission(userId, body); return { missionId: r.mission.id, needsListing: r.needsListing }; }
    case "trade": return { missionId: (await createTradeMission(userId, body)).id };
    case "liquidate": return { missionId: (await createBulkSale(userId, body)).mission.id };
  }
});
