import type { Metadata } from "next";
import { MapShell } from "@/components/map/MapShell";
import { MapView } from "@/components/map/MapView";
import { api } from "@/lib/api-server";
import { JURISDICTION } from "@/lib/config";
import { MAP } from "@/lib/copy";
import { mapParams } from "@/lib/filters";
import { isStale, lastUpdated, loadJurisdiction, officialLabels } from "@/lib/jurisdiction";

export const metadata: Metadata = {
  title: "Map",
  description: "Every restaurant in King County on one map, with its Klybite rating and the official one.",
  alternates: { canonical: "/map" },
};

type Params = Record<string, string | string[] | undefined>;

export default async function MapPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  // The map loads its own data and says so if that fails, so a missing jurisdiction is fine here.
  const here = await loadJurisdiction(api, JURISDICTION);

  return (
    <MapShell title={MAP.title} stale={isStale(here)}>
      <MapView {...mapParams(params)} officialLabels={officialLabels(here)} updated={lastUpdated(here)} />
    </MapShell>
  );
}
