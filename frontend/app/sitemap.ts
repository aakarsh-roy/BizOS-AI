import type { MetadataRoute } from "next";
import { getAppUrl } from "@/lib/brand";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = await getAppUrl();
  return ["", "/privacy", "/terms"].map((path) => ({ url: `${url}${path || "/"}` }));
}
