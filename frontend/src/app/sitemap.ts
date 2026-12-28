import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { FEED_SLUGS } from "@/lib/lists";

/** The fixed pages. Search engines find each place through the lists on them. */
export default function sitemap(): MetadataRoute.Sitemap {
  const feeds = FEED_SLUGS.map((slug) => `/discover/${slug}`);
  return ["/", "/map", "/discover", ...feeds, "/about", "/contact", "/privacy", "/terms"].map((path) => ({
    url: new URL(path, SITE_URL).href,
  }));
}
