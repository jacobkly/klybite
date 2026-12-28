// What Discover shows besides its feeds. Every extra part can be missing on its own.
import type { Api } from "./api";
import { loadedCounties } from "./jurisdiction";
import { loadFeeds, type FeedsBundle } from "./lists";
import type { AreaEnvelope, BoundaryCollection, ChainSummary, Facets, Jurisdiction, Tier } from "./types";
import { PATIENCE, within } from "./within";

/** Asks for a few more than it shows, since some big names are kiosks nobody rates. */
const CHAINS_ASKED = 16;
const CHAINS_SHOWN = 8;

export type City = { key: string; name: string; places: number; rated: number; counts: Partial<Record<Tier, number>> };

type Letter = "A" | "B" | "C" | "D";
const LETTERS: Letter[] = ["A", "B", "C", "D"];

/** Fewer than this and "out of every 100" would be made up. */
const STORY_MIN_RATED = 100;

/** How one county rates and what its inspectors mark, told as a short story. */
export type Story = {
  county: string;
  /** The end of the county page's address, like "king". */
  key: string;
  rated: number;
  /** Each letter's real count, and its share of 100 places. The shares add up to 100. */
  letters: { tier: Letter; places: number; of100: number }[];
  routine: number;
  finds: AreaEnvelope["data"]["common_violations"];
};

export type DiscoverBundle = FeedsBundle & {
  /** From the county with the most places. */
  story: Story | null;
  /** The biggest chains in the county with the most places. */
  chains: { county: string; list: ChainSummary[] } | null;
  /** Every city with places, the one with the most first. */
  cities: City[];
  /** Places inspected in the last 6 months. Null when a county's number is missing. */
  inspected: number | null;
};

type DiscoverApi = Pick<Api, "feeds" | "jurisdictions" | "chains" | "boundaries" | "facets" | "area">;

export async function loadDiscover(api: DiscoverApi, now = new Date(), patience = PATIENCE): Promise<DiscoverBundle> {
  const counties = within(patience, api.jurisdictions().then(loadedCounties)).then((c) => c ?? []);
  const each = async <T>(load: (slug: string) => Promise<T>) =>
    Promise.all((await counties).map((c) => within(patience, load(c.slug))));

  const biggest = counties.then((all) => [...all].sort((a, b) => b.places - a.places)[0] ?? null);

  const [bundle, story, chains, outlines, facets] = await Promise.all([
    loadFeeds(api, undefined, now),
    biggest.then((c) => c && countyStory(api, c, patience)),
    biggest.then((c) => c && bigChains(api, c, patience)),
    each((slug) => api.boundaries(slug, "city")),
    each((slug) => api.facets(slug)),
  ]);
  return {
    ...bundle,
    story,
    chains,
    cities: listCities(outlines.filter((o) => o !== null)),
    inspected: inspectedLately(facets.map((f) => f?.data ?? null)),
  };
}

async function countyStory(api: DiscoverApi, county: Jurisdiction, patience: number): Promise<Story | null> {
  // A county's area goes by the last part of its slug: "us-wa-king" is "king"
  const env = await within(patience, api.area("county", county.slug.split("-").slice(2).join("-")));
  return env && toStory(env.data);
}

export function toStory(area: AreaEnvelope["data"]): Story | null {
  const places = LETTERS.map((tier) => area.tier_counts[tier] ?? 0);
  const rated = places.reduce((sum, n) => sum + n, 0);
  if (rated < STORY_MIN_RATED) return null;
  const shares = outOf100(places);
  return {
    county: area.name,
    key: area.key,
    rated,
    letters: LETTERS.map((tier, i) => ({ tier, places: places[i]!, of100: shares[i]! })),
    routine: area.routine_inspections_24m,
    finds: area.common_violations,
  };
}

/** Whole numbers that add up to 100. What rounding down leaves goes to the largest remainders. */
export function outOf100(counts: readonly number[]): number[] {
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total === 0) return counts.map(() => 0);
  const exact = counts.map((n) => (n / total) * 100);
  const whole = exact.map(Math.floor);
  const left = 100 - whole.reduce((sum, n) => sum + n, 0);
  const next = exact.map((x, i) => ({ i, rest: x - whole[i]! })).sort((a, b) => b.rest - a.rest);
  for (const { i } of next.slice(0, left)) whole[i]! += 1;
  return whole;
}

async function bigChains(api: DiscoverApi, county: Jurisdiction, patience: number): Promise<DiscoverBundle["chains"]> {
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
