"use client";

import { Suspense, lazy, useCallback } from "react";
import { clientApi } from "@/lib/api-client";
import { mapOf } from "@/lib/copy";
import { inArea } from "@/lib/geo";
import { decodePins, pinsFromPlaces } from "@/lib/pins";
import type { AreaKind, PlaceSummary } from "@/lib/types";
import { DESKTOP, TABLET, useMedia } from "@/lib/use-media";
import type { ListMapData } from "../map/LiveListMap";
import { seedSummaries } from "../map/useSummary";
import styles from "./lists.module.css";

// Loaded only when there's room for a map, so phones never download it.
const LiveListMap = lazy(() => import("../map/LiveListMap").then((m) => ({ default: m.LiveListMap })));

/** The API's most per request. The biggest chain has fewer than 300. */
const ALL_LOCATIONS = 500;

/** Holds the map's spot from the first paint, so nothing jumps when it loads. */
function ListMap({
  label,
  load,
  small = false,
  className = styles.map,
}: {
  label: string;
  load: () => Promise<ListMapData>;
  small?: boolean;
  /** Its spot on the page, when that isn't the tall one beside a list. */
  className?: string;
}) {
  const show = useMedia(small ? TABLET : DESKTOP);
  return (
    <div className={className} data-small={small || undefined}>
      {show && (
        <Suspense fallback={null}>
          <LiveListMap label={label} load={load} />
        </Suspense>
      )}
    </div>
  );
}

/** Every location of a chain in one county (S7), not just the page of the list that's showing. Tablets get a small one. */
export function ChainMap({ id, name, county }: { id: string; name: string; county: string }) {
  const load = useCallback(async () => {
    const { data } = await clientApi.chainPlaces(id, { jurisdiction: county, limit: ALL_LOCATIONS });
    seedSummaries(data);
    return { pins: pinsFromPlaces(data) };
  }, [id, county]);
  return <ListMap small label={mapOf(`${name} locations`)} load={load} />;
}

/** An area's outline and every place inside it (S8). Uses the same pins as the full map. */
export function AreaMap({ kind, areaKey, name, top }: { kind: AreaKind; areaKey: string; name: string; top: PlaceSummary[] }) {
  const load = useCallback(async () => {
    const [outline, pins] = await Promise.all([clientApi.areaBoundary(kind, areaKey), clientApi.pins()]);
    seedSummaries(top);
    return { pins: decodePins(pins).filter((p) => inArea(outline.geometry, p)), outline };
  }, [kind, areaKey, top]);
  return <ListMap label={mapOf(name)} load={load} />;
}

/** The places in the feeds on this page (S9). */
export function FeedMap({ label, places, className }: { label: string; places: PlaceSummary[]; className?: string }) {
  const load = useCallback(async () => {
    seedSummaries(places);
    return { pins: pinsFromPlaces(places) };
  }, [places]);
  return <ListMap label={mapOf(label)} load={load} className={className} />;
}
