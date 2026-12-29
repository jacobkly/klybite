import type { MetadataRoute } from "next";
import { api } from "@/lib/api-server";
import { SITE_URL } from "@/lib/config";
import { sitemapPaths } from "@/lib/sitemap";

// Made per request so a build never needs the API. The API reads are still cached for five minutes.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return (await sitemapPaths(api)).map((path) => ({ url: new URL(path, SITE_URL).href }));
}
