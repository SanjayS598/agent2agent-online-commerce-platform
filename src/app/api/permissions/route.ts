import { z } from "zod";
import { route, forbidden } from "@/lib/server/http";
import { db } from "@/lib/supabase/admin";
import { isEscalation, updatePermissions } from "@/lib/domain/account";
import { verifyPassword } from "@/lib/server/stepup";
import { CATEGORY_BY_SLUG } from "@/lib/catalog";

const lim = z.number().int().min(0).max(10_000_000);
const cats = z.array(z.string().refine((c) => !!CATEGORY_BY_SLUG[c], "Unknown category")).max(20);

export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId }) => {
  const { data } = await db().from("agent_permissions").select("*").eq("user_id", userId).single();
  return { permissions: data };
});

export const PUT = route({
  rate: [20, 60],
  body: z.object({
    version: z.number().int(),
    password: z.string().max(200).optional(),
    patch: z.object({
      max_per_transaction_cents: lim.optional(), daily_limit_cents: lim.optional(), weekly_limit_cents: lim.optional(), monthly_limit_cents: lim.optional(),
      max_shipping_cents: lim.optional(), approval_threshold_cents: lim.optional(), max_outstanding_cents: lim.optional(), min_seller_reputation: z.number().min(0).max(5).optional(), auto_purchase_enabled: z.boolean().optional(), auto_sale_enabled: z.boolean().optional(),
      auto_purchase_categories: cats.optional(), restricted_categories: cats.optional(), default_payment_method_id: z.string().uuid().nullish(), default_payout_account_id: z.string().uuid().nullish(),
    }).strict(),
  }),
}, async ({ user, userId, body, ip, via }) => {
  if (via !== "session") throw forbidden("Spending authority can only be changed by you, in the app.");
  const { data: before } = await db().from("agent_permissions").select("*").eq("user_id", userId).single();
  // Explicit, authenticated consent for any increase in authority.
  if (before && isEscalation(before, body.patch)) await verifyPassword(userId, user!.email, body.password);
  const permissions = await updatePermissions(userId, body.patch, body.version, { actor: "user", ip });
  return { permissions };
});
