// The quiet basemap from the brief: Positron's calm grays with a soft green for parks and a
// soft blue for water. No points of interest, no shields, no buildings until street level.
// Pins are the only "things" on the map.

/** OpenFreeMap's Positron style. Free, no key, no account. */
export const BASEMAP_URL = "https://tiles.openfreemap.org/styles/positron";

export const QUIET = {
  park: "#dfe9d8",
  wood: "#e4ebdf",
  water: "#c6d8e6",
  waterway: "#b7cde0",
  waterLabel: "#5a7490",
  roadName: "#8a9098",
  placeLabel: "#3f454d",
  minorPlaceLabel: "#646a72",
} as const;

type Layer = {
  id: string;
  type: string;
  minzoom?: number;
  "source-layer"?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
};

export type Style = { version: number; layers: Layer[]; [key: string]: unknown };

const DROP = [/^highway-shield/, /^road_shield/, /^airport$/, /^poi/];

const PAINT: Record<string, Record<string, unknown>> = {
  park: { "fill-color": QUIET.park },
  landcover_wood: { "fill-color": QUIET.wood },
  water: { "fill-color": QUIET.water },
  waterway: { "line-color": QUIET.waterway },
  water_name_point_label: { "text-color": QUIET.waterLabel },
  water_name_line_label: { "text-color": QUIET.waterLabel },
  "highway-name-major": { "text-color": QUIET.roadName },
  "highway-name-minor": { "text-color": QUIET.roadName },
  "highway-name-path": { "text-color": QUIET.roadName },
  label_city: { "text-color": QUIET.placeLabel },
  label_city_capital: { "text-color": QUIET.placeLabel },
  label_town: { "text-color": QUIET.placeLabel },
  label_village: { "text-color": QUIET.minorPlaceLabel },
  label_other: { "text-color": QUIET.minorPlaceLabel },
};

const STREET_LEVEL = 15;

/** Returns a quieter copy of the Positron style. Unknown layers pass through unchanged. */
export function quietStyle<S extends Style>(style: S): S {
  const layers = style.layers
    .filter((l) => l["source-layer"] !== "poi" && !DROP.some((re) => re.test(l.id)))
    .map((l) => {
      const next: Layer = { ...l };
      const paint = PAINT[l.id];
      if (paint) next.paint = { ...l.paint, ...paint };
      if (l.id === "building") next.minzoom = STREET_LEVEL;
      return next;
    });
  return { ...style, layers };
}
