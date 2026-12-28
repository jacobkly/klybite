// What Discover shows besides its feeds. Every extra part can be missing on its own.
import type { Api } from "./api";
import { loadedCounties } from "./jurisdiction";
import { loadFeeds, type FeedsBundle } from "./lists";
import type { BoundaryCollection, ChainSummary, Facets, Jurisdiction, Tier } from "./types";
import { PATIENCE, within } from "./within";

/** Asks for a few more than it shows, since some big names are kiosks nobody rates. */
const CHAINS_ASKED = 16;
const CHAINS_SHOWN = 8;

export type City = { key: string; name: string; places: number; rated: number; counts: Partial<Record<Tier, number>> };

export type DiscoverBundle = FeedsBundle & {
  /** The biggest chains in the county with the most places. */
  chains: { county: string; list: ChainSummary[] } | null;
  /** Every city with places, the one with the most first. */
  cities: City[];
  /** Places inspected in the last 6 months. Null when a county's number is missing. */
  inspected: number | null;
};

type DiscoverApi = Pick<Api, "feeds" | "jurisdictions" | "chains" | "boundaries" | "facets">;

export async function loadDiscover(api: DiscoverApi, now = new Date(), patience = PATIENCE): Promise<DiscoverBundle> {
  const counties = within(patience, api.jurisdictions().then(loadedCounties)).then((c) => c ?? []);
  const each = async <T>(load: (slug: string) => Promise<T>) =>
    Promise.all((await counties).map((c) => within(patience, load(c.slug))));

  const [bundle, chains, outlines, facets] = await Promise.all([
    loadFeeds(api, undefined, now),
    counties.then((c) => bigChains(api, c, patience)),
    each((slug) => api.boundaries(slug, "city")),
    each((slug) => api.facets(slug)),
  ]);
  return {
    ...bundle,
    chains,
    cities: listCities(outlines.filter((o) => o !== null)),
    inspected: inspectedLately(facets.map((f) => f?.data ?? null)),
  };
}

async function bigChains(api: DiscoverApi, counties: Jurisdiction[], patience: number): Promise<DiscoverBundle["chains"]> {
  const county = [...counties].sort((a, b) => b.places - a.places)[0];
  if (!county) return null;
  const env = await within(patience, api.chains(county.slug, { limit: CHAINS_ASKED }));
  const list = env ? pickChains(env.data) : [];
  return list.length > 0 ? { county: county.short_name, list } : null;
}

/** Leaves out a chain when most of its locations have no rating, since its share would say little. */
export function pickChains(chains: readonly ChainSummary[]): ChainSummary[] {
  return chains.filter((c) => c.rated_locations * 2 >= c.locations && c.rated_locations > 0).slice(0, CHAINS_SHOWN);
}

/** Cities with places. One that crosses a county line comes from both, so the fuller count stays. */
export function listCities(outlines: readonly Pick<BoundaryCollection, "features">[]): City[] {
  const byKey = new Map<string, City>();
  for (const { properties: p } of outlines.flatMap((o) => o.features)) {
    if (p.places === 0 || p.places <= (byKey.get(p.key)?.places ?? 0)) continue;
    byKey.set(p.key, { key: p.key, name: p.name, places: p.places, rated: p.rated, counts: p.tier_counts });
  }
  return [...byKey.values()].sort((a, b) => b.places - a.places || a.name.localeCompare(b.name));
}

/** Adds the counties up. Null when one is missing, since the total would come up short. */
export function inspectedLately(facets: readonly (Facets | null)[]): number | null {
  if (facets.length === 0) return null;
  let total = 0;
  for (const f of facets) {
    const n = f?.inspected_within["6m"];
    if (n === undefined) return null;
    total += n;
  }
  return total;
}
