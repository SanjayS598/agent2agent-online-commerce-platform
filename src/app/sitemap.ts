import type { MetadataRoute } from "next";
import { publicEnv } from "@/lib/env";
import { POLICIES } from "@/lib/routes";

export const dynamic = "force-dynamic";
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/pricing", "/developers", "/signup", "/login", ...POLICIES.map((p) => p.href)].map((p) => ({ url: `${publicEnv.appUrl}${p}` }));
}
