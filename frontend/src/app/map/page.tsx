import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { InfoIcon } from "@/components/icons";
import { MapView } from "@/components/map/MapView";
import { api } from "@/lib/api-server";
import { JURISDICTION } from "@/lib/config";
import { MAP, STALE_BANNER } from "@/lib/copy";
import { MAP_DIMS, parseFilters } from "@/lib/filters";
import { isStale, loadJurisdiction, officialLabels } from "@/lib/jurisdiction";
import styles from "./map-page.module.css";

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
    <div className={styles.shell}>
      <SiteHeader />
      <main id="main" className={styles.main}>
        <h1 className="visually-hidden">{MAP.title}</h1>
        {isStale(here) && (
          <p role="status" className={styles.stale}>
            <InfoIcon size={16} />
            {STALE_BANNER}
          </p>
        )}
        <MapView
          initialId={typeof params.p === "string" ? params.p : null}
          initialFilters={parseFilters(params, MAP_DIMS)}
          openFilters={params.filters === "open"}
          officialLabels={officialLabels(here)}
        />
      </main>
    </div>
  );
}
