import type { Metadata } from "next";
import { MapShell } from "@/components/map/MapShell";
import { MapView } from "@/components/map/MapView";
import type { MapSearch } from "@/components/map/useMapSearch";
import { api } from "@/lib/api-server";
import { COVERAGE, MAP, SEARCH, attributionLine } from "@/lib/copy";
import { mapParams } from "@/lib/filters";
import { countyNames, lastUpdated, loadCounties, officialLabels, staleCounties } from "@/lib/jurisdiction";
import { cleanQuery, findPlaces } from "@/lib/search";

type Params = Record<string, string | string[] | undefined>;
type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = cleanQuery((await searchParams).q);
  return {
    title: q ? SEARCH.title : MAP.title,
    description: `Restaurants in ${COVERAGE} on one map, with a Klybite rating for each and a link to the official record. Search by name, street or ZIP code.`,
    alternates: { canonical: "/map" },
    // Result pages are endless and thin. The place pages are what should be found.
    ...(q && { robots: { index: false, follow: true } }),
  };
}

/** The search is done here too, so results are there before the map or any JavaScript has loaded. */
async function search(q: string): Promise<MapSearch | null> {
  if (!q) return null;
  try {
    return { q, status: "ready", ...(await findPlaces(api, q)), error: null, fit: true };
  } catch {
    return { q, status: "error", places: [], areas: [], error: SEARCH.failed, fit: false };
  }
}

export default async function MapPage({ searchParams }: Props) {
  const params = await searchParams;
  const initial = mapParams(params);
  // The map loads its own data and says so if that fails, so having no counties is fine here.
  const [initialSearch, counties] = await Promise.all([search(initial.initialQuery), loadCounties(api)]);

  return (
    <MapShell title={MAP.title} stale={staleCounties(counties)}>
      <MapView
        // A link to another search or filter starts fresh
        key={JSON.stringify(params)}
        {...initial}
        initialSearch={initialSearch}
        officialLabels={officialLabels(counties)}
        counties={counties.map((c) => ({ slug: c.slug, name: c.short_name }))}
        credit={attributionLine(lastUpdated(counties), countyNames(counties))}
      />
    </MapShell>
  );
}
