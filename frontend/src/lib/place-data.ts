import { ApiError, type Api } from "./api";
import { closureDate } from "./place";
import type { AreaStats, InspectionPage, Place, PlaceSummary, Similar } from "./types";

/** Everything the place page shows, loaded in one go. */
export type PlaceBundle = {
  place: Place;
  attribution: string;
  inspections: InspectionPage;
  nearby: PlaceSummary[];
  similar: Similar | null;
  area: AreaStats | null;
  closedOn: string | null;
};

const settled = <T,>(r: PromiseSettledResult<T>): T | null => (r.status === "fulfilled" ? r.value : null);

/**
 * Loads a place and its side blocks. Returns null for a 404. A side block that fails is
 * left out (hide, don't guess) so one slow endpoint never takes the whole page down.
 */
export async function loadPlace(api: Api, id: string): Promise<PlaceBundle | null> {
  let place: Place;
  let attribution: string;
  try {
    const env = await api.place(id);
    place = env.data;
    attribution = env.meta.attribution;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }

  const located = place.location !== null;
  const [inspections, nearby, similar, area] = await Promise.allSettled([
    api.placeInspections(place.id),
    located ? api.nearby(place.id, { limit: 5 }) : Promise.resolve(null),
    located ? api.similar(place.id) : Promise.resolve(null),
    place.area.zip ? api.area("zip", place.area.zip) : Promise.resolve(null),
  ]);

  const page = settled(inspections) ?? ({ data: [], next_cursor: null } as unknown as InspectionPage);
  return {
    place,
    attribution,
    inspections: page,
    nearby: settled(nearby)?.data ?? [],
    similar: settled(similar)?.data ?? null,
    area: settled(area)?.data ?? null,
    closedOn: closureDate(page.data),
  };
}

/** Just the place, for pages that need nothing else. Returns null for a 404. */
export async function loadReportPlace(api: Api, id: string): Promise<Place | null> {
  try {
    return (await api.place(id)).data;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}
