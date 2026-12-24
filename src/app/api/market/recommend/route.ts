import { z } from "zod";
import { route, zText } from "@/lib/server/http";
import { CATEGORY_BY_SLUG } from "@/lib/catalog";
import { recommendFor } from "@/lib/domain/recommend";

/** Price recommendation for the listing form. It returns evidence and options; the seller decides. */
export const POST = route({
  auth: "user_or_key", scope: "read", rate: [30, 60],
  body: z.object({
    title: zText(120).min(2, "Add a title first"), category: z.string().refine((c) => !!CATEGORY_BY_SLUG[c], "Choose a category first"), productKey: z.string().max(60).nullish(), condition: z.enum(["new", "like_new", "good", "fair", "poor"]),
    specs: z.record(z.string().max(40), z.union([z.string().max(120), z.number()])).default({}), defects: z.array(zText(200)).max(20).default([]), ships: z.boolean().default(true),
    shippingPayer: z.enum(["buyer", "seller", "split"]).default("buyer"), weightOz: z.number().int().min(1).max(2400).nullish(),
  }),
}, async ({ userId, body }) => ({ recommendation: await recommendFor(userId, body) }));
