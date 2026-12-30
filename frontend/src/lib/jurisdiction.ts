// Facts about the counties Klybite covers that several screens need.
import { NONE, officialKey } from "./filters";
import type { Jurisdiction, JurisdictionList } from "./types";

type JurisdictionsApi = { jurisdictions: () => Promise<JurisdictionList> };

/** Counties with places to show. One that's set up but not loaded yet stays out. */
export function loadedCounties(list: JurisdictionList): Jurisdiction[] {
  return list.data.filter((j) => j.places > 0);
}

/** Empty when the API is down. Screens still work without it, just with less context. */
export async function loadCounties(api: JurisdictionsApi): Promise<Jurisdiction[]> {
  try {
    return loadedCounties(await api.jurisdictions());
  } catch {
    return [];
  }
}

export type AboutBundle = { counties: Jurisdiction[]; methodVersion: string | null };

/** What the About page needs. Empty when the API is down. The method still explains itself. */
export async function loadAbout(api: JurisdictionsApi): Promise<AboutBundle> {
  try {
    const list = await api.jurisdictions();
    return { counties: loadedCounties(list), methodVersion: list.meta.method_version };
  } catch {
    return { counties: [], methodVersion: null };
  }
}

export function countyNames(counties: readonly { short_name: string }[]): string[] {
  return counties.map((c) => c.short_name);
}

/** One county's official labels for the filters, best first. */
export type OfficialGroup = { county: string; options: { key: string; label: string }[] };

/**
 * The labels each county publishes, word for word. Counties without a rating are left out. A rank
 * two counties share goes to the first one, since the map only carries the rank.
 */
export function officialGroups(counties: readonly Jurisdiction[]): OfficialGroup[] {
  const seen = new Set<string>([NONE]);
  const groups = counties.map((j) => {
    const options = (j.rating_system?.labels ?? [])
      .map((l) => ({ key: officialKey(l.rank, l.label, j.slug), label: l.label }))
      .filter(({ key }) => !seen.has(key) && seen.add(key));
    return { county: j.short_name, options };
  });
  return groups.filter((g) => g.options.length > 0);
}

/** When one county's newest source data is from. */
function newestData(j: Jurisdiction): string | null {
  const dates = j.sources.map((s) => s.last_source_data_at).filter((d): d is string => Boolean(d));
  return dates.sort().at(-1) ?? null;
}

/** For the attribution line. With several counties it's the one furthest behind, so it never oversells. */
export function lastUpdated(counties: readonly Jurisdiction[]): string | null {
  const dates = counties.map(newestData).filter((d): d is string => d !== null);
  return dates.sort()[0] ?? null;
}

/** Names of the counties whose data is behind. */
export function staleCounties(counties: readonly Jurisdiction[]): string[] {
  return countyNames(counties.filter((j) => j.sources.some((s) => s.stale)));
}
