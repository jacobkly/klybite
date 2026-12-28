"use client";

import { useCallback, useRef, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { SEARCH, errorLine } from "@/lib/copy";
import { type Here, SEARCH_LIMIT, findPlaces } from "@/lib/search";
import type { AreaRef, PlaceSummary } from "@/lib/types";

export type MapSearch = {
  q: string;
  status: "loading" | "ready" | "error";
  places: PlaceSummary[];
  /** Cities, neighborhoods and ZIP codes with that name. */
  areas: AreaRef[];
  error: string | null;
  /** Fit the map to the results. A search of the area on screen leaves the map where it is. */
  fit: boolean;
};

/** Three decimals is about 100 m. Enough to rank by distance, and no more exact than that. */
export function roundHere({ lat, lng }: Here): Here {
  return { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 };
}

/**
 * Search on the map (S3). On its own it covers every county. "Search this area" sends the map's
 * center, so nearer matches come first. `initial` is what the server already found.
 */
export function useMapSearch(initial: MapSearch | null = null) {
  const latest = useRef(0);
  const [search, setSearch] = useState(initial);

  const run = useCallback(async (q: string, near?: Here) => {
    const id = ++latest.current;
    if (!q) return setSearch(null);
    const fit = !near;
    // The old list stays until the new one is ready, so typing doesn't make the page blink.
    setSearch((s) => ({ q, status: "loading", places: s?.places ?? [], areas: s?.areas ?? [], error: null, fit }));
    try {
      if (near) {
        const found = await clientApi.search({ q, limit: SEARCH_LIMIT, ...roundHere(near) });
        if (id !== latest.current) return;
        setSearch((s) => ({ q, status: "ready", places: found.data, areas: s?.areas ?? [], error: null, fit }));
      } else {
        const found = await findPlaces(clientApi, q);
        if (id !== latest.current) return;
        setSearch({ q, status: "ready", ...found, error: null, fit });
      }
    } catch (err) {
      if (id !== latest.current) return;
      setSearch({ q, status: "error", places: [], areas: [], error: errorLine(err, SEARCH.failed), fit: false });
    }
  }, []);

  const clear = useCallback(() => {
    latest.current++;
    setSearch(null);
  }, []);

  return { search, run, clear };
}
