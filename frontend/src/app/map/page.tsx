import type { Metadata } from "next";
import { MapShell } from "@/components/map/MapShell";
import { MapView } from "@/components/map/MapView";
import { api } from "@/lib/api-server";
import { COVERAGE, MAP, attributionLine } from "@/lib/copy";
import { mapParams } from "@/lib/filters";
import { countyNames, lastUpdated, loadCounties, officialLabels, staleCounties } from "@/lib/jurisdiction";

export const metadata: Metadata = {
  title: "Map",
  description: `Restaurants in ${COVERAGE} on one map, with a Klybite rating for each and a link to the official record.`,
  alternates: { canonical: "/map" },
};

type Params = Record<string, string | string[] | undefined>;

export default async function MapPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  // The map loads its own data and says so if that fails, so having no counties is fine here.
  const counties = await loadCounties(api);

  return (
    <MapShell title={MAP.title} stale={staleCounties(counties)}>
      <MapView
        {...mapParams(params)}
        officialLabels={officialLabels(counties)}
        credit={attributionLine(lastUpdated(counties), countyNames(counties))}
      />
    </MapShell>
  );
}
