import type { MetadataRoute } from "next";
import { publicEnv } from "@/lib/env";
import { MEMBER_ROUTES } from "@/lib/routes";

export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/", "/api/media/"], disallow: ["/api/", "/track/", ...MEMBER_ROUTES.map((r) => `/${r}`)] }, sitemap: `${publicEnv.appUrl}/sitemap.xml` };
}
