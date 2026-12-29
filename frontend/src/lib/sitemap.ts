// Every page search engines should know about.
import type { Api } from "./api";
import { loadedCounties } from "./jurisdiction";
import { FEED_SLUGS, chainHref } from "./lists";
import { decodePins } from "./pins";
import type { AreaKind } from "./types";

/** The most addresses one sitemap file may hold. Past this it has to be split into several. */
export const SITEMAP_MAX = 50_000;

const FIXED = [
  "/",
  "/map",
  "/discover",
  ...FEED_SLUGS.map((slug) => `/discover/${slug}`),
  "/about",
  "/contact",
  "/privacy",
  "/terms",
];

const KINDS: AreaKind[] = ["city", "zip", "neighborhood"];
const CHAIN_PAGE = 100;

type SitemapApi = Pick<Api, "jurisdictions" | "boundaries" | "chains" | "pins">;

/**
 * The fixed pages, then every area, chain and place we show. Places come last, so they're what
 * gets cut at the limit. A place we couldn't put on the map isn't in the list, but its chain,
 * its neighbors and search still lead to it.
 *
 * It throws when the API is down. Search engines keep the list they have and try again, where a
 * short list would tell them the places are gone.
 */
export async function sitemapPaths(api: SitemapApi): Promise<string[]> {
  const counties = loadedCounties(await api.jurisdictions()).map((j) => j.slug);
  const areas = new Set<string>();
  const chains = new Map<string, string[]>(); // chain -> the counties it's in

  // One request at a time. Nobody is waiting on this page.
  for (const county of counties) {
    for (const kind of KINDS) {
      for (const { properties: a } of (await api.boundaries(county, kind)).features) {
        if (a.places > 0) areas.add(`/areas/${kind}/${encodeURIComponent(a.key)}`);
      }
    }
    for (let offset = 0; ; offset += CHAIN_PAGE) {
      const { data } = await api.chains(county, { limit: CHAIN_PAGE, offset });
      for (const c of data) chains.set(c.id, [...(chains.get(c.id) ?? []), county]);
      if (data.length < CHAIN_PAGE) break;
    }
  }

  const chainPaths = [...chains].flatMap(([id, where]) =>
    // The same address each chain page gives as its own
    (where.length > 1 ? where : [null]).map((county) => chainHref(id, { sort: "best", page: 1, county })),
  );
  const places = decodePins(await api.pins()).map((p) => `/p/${p.id}`);
  return [...FIXED, ...areas, ...chainPaths, ...places].slice(0, SITEMAP_MAX);
}
