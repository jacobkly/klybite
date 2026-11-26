import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { InfoIcon } from "@/components/icons";
import { MapView } from "@/components/map/MapView";
import { api } from "@/lib/api-server";
import { JURISDICTION } from "@/lib/config";
import { MAP, STALE_BANNER } from "@/lib/copy";
import styles from "./map-page.module.css";

export const metadata: Metadata = {
  title: "Map",
  description: "Every restaurant in King County on one map, with its Klybite rating and the official one.",
  alternates: { canonical: "/map" },
};

async function isStale(): Promise<boolean> {
  try {
    const { data } = await api.jurisdictions();
    const here = data.find((j) => j.slug === JURISDICTION);
    return Boolean(here?.sources.some((s) => s.stale));
  } catch {
    // The map loads its own data and says so if that fails.
    return false;
  }
}

export default async function MapPage({ searchParams }: { searchParams: Promise<{ p?: string | string[] }> }) {
  const { p } = await searchParams;
  const stale = await isStale();

  return (
    <div className={styles.shell}>
      <SiteHeader />
      <main id="main" className={styles.main}>
        <h1 className="visually-hidden">{MAP.title}</h1>
        {stale && (
          <p role="status" className={styles.stale}>
            <InfoIcon size={16} />
            {STALE_BANNER}
          </p>
        )}
        <MapView initialId={typeof p === "string" ? p : null} />
      </main>
    </div>
  );
}
