"use client";

import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { MapPlaceholder, MapShell } from "@/components/map/MapShell";
import { clientApi } from "@/lib/api-client";
import { HOME, attributionLine } from "@/lib/copy";
import { mapParams } from "@/lib/filters";
import { countyNames, lastUpdated, loadCounties, officialLabels, staleCounties } from "@/lib/jurisdiction";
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
  const [counties, setCounties] = useState<Jurisdiction[]>([]);
  const labels = useMemo(() => officialLabels(counties), [counties]);

  useEffect(() => {
    let live = true;
    void loadCounties(clientApi).then((list) => {
      if (live) setCounties(list);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <MapShell title={HOME.title} stale={staleCounties(counties)}>
      <Suspense fallback={<MapPlaceholder />}>
        <MapView
          {...initial}
          officialLabels={labels}
          credit={attributionLine(lastUpdated(counties), countyNames(counties))}
        />
      </Suspense>
    </MapShell>
  );
}
