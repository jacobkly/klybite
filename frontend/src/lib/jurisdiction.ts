// Facts about a jurisdiction that several screens need.
import type { Jurisdiction, JurisdictionList } from "./types";

/** Official labels by rank ("1" to "Excellent"), exactly as the health department publishes them. */
export function officialLabels(j: Jurisdiction | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of j?.rating_system?.labels ?? []) {
    if (l.rank) out[String(l.rank)] = l.label;
  }
  return out;
}

export function findJurisdiction(list: JurisdictionList, slug: string): Jurisdiction | null {
  return list.data.find((j) => j.slug === slug) ?? null;
}

/** null when the API is down. Screens still work without it, just with less context. */
export async function loadJurisdiction(
  api: { jurisdictions: () => Promise<JurisdictionList> },
  slug: string,
): Promise<Jurisdiction | null> {
  try {
    return findJurisdiction(await api.jurisdictions(), slug);
  } catch {
    return null;
  }
}

/** When the newest source data is from, for the attribution line. */
export function lastUpdated(j: Jurisdiction | null | undefined): string | null {
  const dates = (j?.sources ?? []).map((s) => s.last_source_data_at).filter((d): d is string => Boolean(d));
  return dates.sort().at(-1) ?? null;
}

export function isStale(j: Jurisdiction | null | undefined): boolean {
  return Boolean(j?.sources.some((s) => s.stale));
}
