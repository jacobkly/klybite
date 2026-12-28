// Search (S3). Ranking by distance happens here, on the device, so a location never goes to the API.
import type { AreaRef, PlaceSummary } from "./types";

/** The API takes 1 to 100 characters. */
export const MAX_QUERY = 100;
/** The API's most per search. There's no next page. */
export const SEARCH_LIMIT = 50;

/** The area search takes up to 60 characters. */
export const MAX_AREA_QUERY = 60;

type SearchApi = {
  search: (p: { q: string; limit: number; lat?: number; lng?: number }) => Promise<{ data: PlaceSummary[] }>;
  areas: (p: { q: string; limit: number }) => Promise<{ data: AreaRef[] }>;
};

/** Places and areas for one search. The areas are extra, so the places still show when those fail. */
export async function findPlaces(api: SearchApi, q: string): Promise<{ places: PlaceSummary[]; areas: AreaRef[] }> {
  const [places, areas] = await Promise.all([
    api.search({ q, limit: SEARCH_LIMIT }),
    q.length <= MAX_AREA_QUERY ? api.areas({ q, limit: 3 }).catch(() => null) : null,
  ]);
  return { places: places.data, areas: areas?.data ?? [] };
}

export type Here = { lat: number; lng: number };

export function cleanQuery(q: string | string[] | null | undefined): string {
  const first = Array.isArray(q) ? q[0] : q;
  return (first ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY);
}

const EARTH_M = 6_371_008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Straight-line distance in meters (haversine). */
export function distanceMeters(a: Here, b: Here): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * With a location, closest first. Places with no map location keep their order at the end.
 * Without one, the API's best-match order stays and distances stay hidden.
 */
export function rankResults(results: readonly PlaceSummary[], here: Here | null): PlaceSummary[] {
  if (!here) return results.map((r) => ({ ...r, distance_m: null }));
  const placed: PlaceSummary[] = [];
  const unplaced: PlaceSummary[] = [];
  for (const r of results) {
    if (r.location) placed.push({ ...r, distance_m: distanceMeters(here, r.location) });
    else unplaced.push({ ...r, distance_m: null });
  }
  placed.sort((a, b) => a.distance_m! - b.distance_m!);
  return [...placed, ...unplaced];
}
