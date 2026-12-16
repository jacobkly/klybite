// Facts about the counties Klybite covers that several screens need.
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

/**
 * Official labels by rank ("1" to "Excellent"), exactly as the health department publishes them.
 * The map only carries ranks, so the first county to use a rank names it.
 */
export function officialLabels(counties: readonly Jurisdiction[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of counties.flatMap((j) => j.rating_system?.labels ?? [])) {
    if (l.rank) out[String(l.rank)] ??= l.label;
  }
  return out;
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
