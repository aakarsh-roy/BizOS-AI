import type { MetadataRoute } from "next";
import { getAppUrl } from "@/lib/brand";

export default async function robots(): Promise<MetadataRoute.Robots> {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/onboarding", "/reset-password", "/verify-email", "/invite"],
    },
    sitemap: `${await getAppUrl()}/sitemap.xml`,
  };
}
