import { route } from "@/lib/server/http";
import { recommendFor } from "@/lib/recs/engine";
import { outsideFor } from "@/lib/recs/outside";
import { SOURCE_NAME } from "@/lib/marketplaces/search";

/**
 * The signed-in user's recommendations (also available to their own agents with the read scope).
 * `?elsewhere=1` adds what other marketplaces have for the things nobody on Amidly is really selling. Real items come first.
 */
export const GET = route({ auth: "user_or_key", scope: "read" }, async ({ userId, req }) => {
  const limit = Math.min(24, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 12));
  const wide = req.nextUrl.searchParams.get("elsewhere") === "1";
  const [all, out] = await Promise.all([recommendFor(userId, wide ? 24 : limit), wide ? outsideFor(userId, limit) : null]);
  const real = all.filter((r) => !r.listing.is_seeded), recs = (out?.picks.length ? real : all).slice(0, limit);
  return { items: recs.map((r) => ({ id: r.listing.id, title: r.listing.title, priceCents: r.listing.price_cents, image: r.listing.image, reason: r.reason, score: r.score })),
    ...(out ? { elsewhere: out.picks.map((p) => ({ id: `${p.offer.source}:${p.offer.externalId}`, title: p.offer.title, priceCents: p.offer.priceCents, image: p.offer.image, reason: `On ${SOURCE_NAME[p.offer.source]}`, url: p.offer.url, takesOffers: p.offer.takesOffers })) } : {}) };
});
