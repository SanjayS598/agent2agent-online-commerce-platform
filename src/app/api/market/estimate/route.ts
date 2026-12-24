import { z } from "zod";
import { route } from "@/lib/server/http";
import { estimateValue } from "@/lib/domain/pricing";
import { identifyProduct } from "@/lib/catalog";

export const GET = route({ auth: "user_or_key", scope: "read", body: z.object({ q: z.string().max(200).optional(), productKey: z.string().max(60).optional(), condition: z.enum(["new", "like_new", "good", "fair", "poor"]).default("good") }) }, async ({ body }) => {
  const key = body.productKey ?? (body.q ? identifyProduct(body.q)?.product.key : undefined);
  return { productKey: key ?? null, estimate: await estimateValue(key ?? null, body.condition) };
});
