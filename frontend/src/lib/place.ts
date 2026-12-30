import { NEW_LINE, isLetter, officialShort, unlistedTitle, unratedLine } from "./copy";
import { formatDate } from "./format";
import type { Inspection, Place, PlaceSummary, Tier } from "./types";

/** Everything the rating components need, from a full place or a list row. */
export type RatingInput = {
  tier: Tier;
  /** The place's own county, like "King County". */
  county: string;
  nativeLabel: string | null;
  nativeRank: number | null;
  lastInspection: string | null;
  firstInspection: string | null;
  metric: number | null;
  inspectionsUsed: number;
  trend: string | null;
  overrideReason: string | null;
  recentlyClosed: boolean;
  /** The health department took it out of its data. Lists never have these places. */
  unlisted: boolean;
  /** The county only posts its latest inspections. Lists don't say. */
  shortHistory: boolean;
  officialUrl: string | null;
};

export function ratingFromPlace(place: Place): RatingInput {
  const k = place.klybite_rating;
  return {
    tier: place.klybite.tier as Tier,
    county: place.jurisdiction.short_name,
    nativeLabel: place.native_rating?.label ?? place.native.label ?? null,
    nativeRank: place.native_rating?.rank ?? place.native.rank ?? null,
    lastInspection: place.last_inspection_date,
    firstInspection: place.first_inspection_date,
    metric: k?.metric ?? null,
    inspectionsUsed: k?.inspections_used ?? 0,
    trend: place.trend?.direction ?? null,
    overrideReason: k?.override_reason ?? null,
    recentlyClosed: k?.override_reason === "recent_closure",
    unlisted: place.status === "unknown",
    shortHistory: place.source.short_history,
    officialUrl: place.links.official ?? null,
  };
}

export function ratingFromSummary(
  row: PlaceSummary & { closed_on?: string | null; recently_closed?: boolean },
): RatingInput {
  return {
    tier: row.klybite.tier as Tier,
    county: row.jurisdiction.short_name,
    nativeLabel: row.native.label ?? null,
    nativeRank: row.native.rank ?? null,
    lastInspection: row.last_inspection_date,
    firstInspection: row.first_inspection_date,
    metric: null,
    inspectionsUsed: 0,
    trend: null,
    overrideReason: null,
    // Feeds carry the closure date. On the map the pin's closure flag says it instead.
    recentlyClosed: Boolean(row.closed_on) || Boolean(row.recently_closed),
    unlisted: false,
    shortHistory: false,
    officialUrl: null,
  };
}

/** A plain summary for link previews and search results. */
export function placeDescription(r: RatingInput): string {
  const parts: string[] = [];
  if (r.recentlyClosed) parts.push("Closed by the health department recently.");
  if (r.unlisted) parts.push(unlistedTitle(r.county));
  parts.push(isLetter(r.tier) ? `Klybite ${r.tier}.` : r.tier === "NEW" ? NEW_LINE : unratedLine(r.county));
  const official = officialShort(r.nativeLabel, r.nativeRank);
  if (official) parts.push(`${official}.`);
  const last = formatDate(r.lastInspection);
  if (last) parts.push(`Last inspected ${last}.`);
  return parts.join(" ");
}

export type TierSpan = { tier: Tier; from: string; to: string | null };

/** Runs of the same tier from the trend history, newest first. */
export function tierSpans(
  history: readonly { as_of: string; tier: string; metric?: number | null }[] | null | undefined,
): TierSpan[] {
  const spans: TierSpan[] = [];
  for (const point of history ?? []) {
    const last = spans[spans.length - 1];
    if (last && last.tier === point.tier) continue;
    if (last) last.to = point.as_of;
    spans.push({ tier: point.tier as Tier, from: point.as_of, to: null });
  }
  return spans.reverse();
}

/** The date of the newest inspection that closed the business, if any. */
export function closureDate(inspections: Inspection[]): string | null {
  let newest: string | null = null;
  for (const i of inspections) {
    if (i.closed_business && (!newest || i.date > newest)) newest = i.date;
  }
  return newest;
}
