import { z } from "zod";
import { route, zText, zCents } from "@/lib/server/http";
import { createUpgradePlan } from "@/lib/domain/missions";
import { identifyProduct } from "@/lib/catalog";

export const POST = route({
  body: z.object({ itemId: z.string().uuid().nullish(), currentTitle: zText(120).min(2), targetTitle: zText(120).min(2), mode: z.enum(["interval", "affordable"]), everyMonths: z.number().int().min(1).max(120).nullish(), maxNetCents: zCents }),
}, async ({ userId, body }) => ({ id: (await createUpgradePlan(userId, { ...body, currentProductKey: identifyProduct(body.currentTitle)?.product.key, targetProductKey: identifyProduct(body.targetTitle)?.product.key })).id }));
