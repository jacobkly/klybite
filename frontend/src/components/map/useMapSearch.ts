"use client";

import { useCallback, useRef, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { SEARCH, errorLine } from "@/lib/copy";
import { type Here, SEARCH_LIMIT } from "@/lib/search";
import type { PlaceSummary } from "@/lib/types";

export type MapSearch = {
  q: string;
  status: "loading" | "ready" | "error";
  places: PlaceSummary[];
  error: string | null;
  /** Fit the map to the results. A search of the area on screen leaves the map where it is. */
  fit: boolean;
};

/** Three decimals is about 100 m. Enough to rank by distance, and no more exact than that. */
export function roundHere({ lat, lng }: Here): Here {
  return { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 };
}

/**
 * Search on the desktop map (S3). On its own it's a general search, the way the brief says a
 * desktop should be. "Search this area" sends the map's center, so nearer matches come first.
 */
export function useMapSearch() {
  const latest = useRef(0);
  const [search, setSearch] = useState<MapSearch | null>(null);

  const run = useCallback(async (q: string, near?: Here) => {
    const id = ++latest.current;
    if (!q) return setSearch(null);
    const fit = !near;
    // The same search over a new area keeps its list until the new one is ready.
    setSearch((s) => ({ q, status: "loading", places: near && s?.q === q ? s.places : [], error: null, fit }));
    try {
      const found = await clientApi.search({ q, limit: SEARCH_LIMIT, ...(near && roundHere(near)) });
      if (id !== latest.current) return;
      setSearch({ q, status: "ready", places: found.data, error: null, fit });
    } catch (err) {
      if (id !== latest.current) return;
      setSearch({ q, status: "error", places: [], error: errorLine(err, SEARCH.failed), fit: false });
    }
  }, []);

  const clear = useCallback(() => {
    latest.current++;
    setSearch(null);
  }, []);

  return { search, run, clear };
}
