"use client";

import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { MapPlaceholder, MapShell } from "@/components/map/MapShell";
import { clientApi } from "@/lib/api-client";
import { JURISDICTION } from "@/lib/config";
import { HOME } from "@/lib/copy";
import { mapParams } from "@/lib/filters";
import { isStale, lastUpdated, loadJurisdiction, officialLabels } from "@/lib/jurisdiction";
import type { Jurisdiction } from "@/lib/types";

// Loaded only here, so phones never download the map to see the home page.
const MapView = lazy(() => import("@/components/map/MapView").then((m) => ({ default: m.MapView })));

/**
 * The desktop home: the live map, the same as `/map`. The home page is static, so what
 * `/map` gets from the server comes from the URL and the API in the browser instead.
 */
export function DesktopMap() {
  // Only ever rendered in the browser, after HomeSwitch sees a desktop.
  const [initial] = useState(() => mapParams(new URLSearchParams(window.location.search)));
  const [here, setHere] = useState<Jurisdiction | null>(null);
  const labels = useMemo(() => officialLabels(here), [here]);

  useEffect(() => {
    let live = true;
    void loadJurisdiction(clientApi, JURISDICTION).then((j) => {
      if (live) setHere(j);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <MapShell title={HOME.title} stale={isStale(here)}>
      <Suspense fallback={<MapPlaceholder />}>
        <MapView {...initial} officialLabels={labels} updated={lastUpdated(here)} />
      </Suspense>
    </MapShell>
  );
}
