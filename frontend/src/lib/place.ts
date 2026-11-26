import type { Inspection, Place, PlaceSummary, Tier } from "./types";

/** Everything the rating components need, from a full place or a list row. */
export type RatingInput = {
  tier: Tier;
  percentile: number | null;
  nativeLabel: string | null;
  nativeRank: number | null;
  lastInspection: string | null;
  firstInspection: string | null;
  metric: number | null;
  inspectionsUsed: number;
  trend: string | null;
  overrideReason: string | null;
  recentlyClosed: boolean;
  officialUrl: string | null;
};

export function ratingFromPlace(place: Place): RatingInput {
  const k = place.klybite_rating;
  return {
    tier: place.klybite.tier as Tier,
    percentile: place.klybite.percentile ?? null,
    nativeLabel: place.native_rating?.label ?? place.native.label ?? null,
    nativeRank: place.native_rating?.rank ?? place.native.rank ?? null,
    lastInspection: place.last_inspection_date,
    firstInspection: place.first_inspection_date,
    metric: k?.metric ?? null,
    inspectionsUsed: k?.inspections_used ?? 0,
    trend: place.trend?.direction ?? null,
    overrideReason: k?.override_reason ?? null,
    recentlyClosed: k?.override_reason === "recent_closure",
    officialUrl: place.links.official ?? null,
  };
}

export function ratingFromSummary(row: PlaceSummary & { closed_on?: string | null }): RatingInput {
  return {
    tier: row.klybite.tier as Tier,
    percentile: row.klybite.percentile ?? null,
    nativeLabel: row.native.label ?? null,
    nativeRank: row.native.rank ?? null,
    lastInspection: row.last_inspection_date,
    firstInspection: row.first_inspection_date,
    metric: null,
    inspectionsUsed: 0,
    trend: null,
    overrideReason: null,
    recentlyClosed: Boolean(row.closed_on),
    officialUrl: null,
  };
}

/** The date of the newest inspection that closed the business, if any. */
export function closureDate(inspections: Inspection[]): string | null {
  let newest: string | null = null;
  for (const i of inspections) {
    if (i.closed_business && (!newest || i.date > newest)) newest = i.date;
  }
  return newest;
}
