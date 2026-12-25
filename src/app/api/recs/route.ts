import { route } from "@/lib/server/http";
import { recommendFor } from "@/lib/recs/engine";

/** The signed-in user's recommendations (also available to their own agents with the read scope). */
export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId, req }) => {
  const limit = Math.min(24, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 12));
  const recs = (await recommendFor(userId, Math.min(24, limit * 2))).filter((r) => !r.listing.is_seeded).slice(0, limit);
  return { items: recs.map((r) => ({ id: r.listing.id, title: r.listing.title, priceCents: r.listing.price_cents, image: r.listing.image, reason: r.reason, score: r.score })) };
});
