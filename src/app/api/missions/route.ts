import { z } from "zod";
import { route, zMoneyCents, zText, forbidden } from "@/lib/server/http";
import { createBuyMission, createLiquidationMission, createUpgradeMission } from "@/lib/domain/missions";
import { createTradeMission } from "@/lib/domain/trading";
import { CATALOG_BY_KEY } from "@/lib/catalog";

const Specs = z.record(z.string().max(40), z.union([z.string().max(80), z.number()]));
const Buy = z.object({
  kind: z.literal("buy"), title: zText(120).min(2), query: zText(300).optional(), productKey: z.string().max(60).nullish(), category: z.string().max(40).nullish(),
  maxTotalCents: zMoneyCents, targetCents: zMoneyCents.nullish(), minCondition: z.enum(["new", "like_new", "good", "fair"]).optional(),
  delivery: z.enum(["ship", "pickup", "either"]).optional(), radiusMiles: z.number().int().min(1).max(500).nullish(), expiresAt: z.string().datetime().nullish(),
  autonomy: z.enum(["scout", "negotiate", "autonomous"]).nullish(), strategy: z.enum(["quick", "balanced", "patient"]).optional(),
  requiredSpecs: Specs.optional(), instruction: zText(1000).optional(),
});
const Upgrade = z.object({ kind: z.literal("upgrade"), currentItemId: z.string().uuid().nullish(), currentTitle: zText(120).min(2), currentProductKey: z.string().max(60).nullish(), targetTitle: zText(120).min(2), targetProductKey: z.string().max(60).nullish(), maxNetCents: zMoneyCents, requireReplacementFirst: z.boolean().default(true) });
const Trade = z.object({ kind: z.literal("trade"), giveItemId: z.string().uuid(), wantTitle: zText(120).min(2), wantProductKey: z.string().max(60).nullish(), maxCashCents: z.number().int().min(0).max(1_000_000), instruction: zText(500).optional() });
const Liquidate = z.object({ kind: z.literal("liquidate"), deadlineAt: z.string().datetime(), itemIds: z.array(z.string().uuid()).max(100).optional(), goal: z.enum(["max", "fast"]).default("max"), instruction: zText(500).optional() });

export const MissionBody = z.discriminatedUnion("kind", [Buy, Upgrade, Trade, Liquidate]);

export const POST = route({ auth: "user_or_key", scope: "missions:write", idempotent: true, body: MissionBody }, async ({ userId, body, via }) => {
  if (via === "api_key" && body.kind === "buy" && body.autonomy && body.autonomy !== "scout") throw forbidden("External agents can't raise autonomy for a mission.");
  switch (body.kind) {
    case "buy": {
      const p = body.productKey ? CATALOG_BY_KEY[body.productKey] : undefined;
      const { mission } = await createBuyMission(userId, { ...body, productKey: p ? p.key : null, query: body.query ?? body.title });
      return { missionId: mission.id };
    }
    case "upgrade": return { missionId: (await createUpgradeMission(userId, body)).mission.id };
    case "trade": return { missionId: (await createTradeMission(userId, body)).id };
    case "liquidate": return { missionId: (await createLiquidationMission(userId, body)).mission.id };
  }
});
