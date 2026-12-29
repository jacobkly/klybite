// Pin layers for the map. Pure data, so the drawing rules from the brief are tested without a map.
//
// One place is always its letter. Places too close to tell apart become a ring that shows their mix.
// Draw order, bottom to top: letters, rings, recent closures, then the selected pin. Closures never
// go into a ring and always sit on top.
import type {
  ExpressionSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
} from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { MIX_KEYS, type MapData, mixOf } from "@/lib/map-data";
import type { Pin } from "@/lib/pins";
import { ringName, ringSize } from "./rings";

export const SOURCE = {
  /** An area's outline, on its own page. */
  area: "kly-area",
  places: "kly-places",
  closures: "kly-closures",
  /** The pin of the search result under the mouse or keyboard (desktop). */
  lifted: "kly-lifted",
  selected: "kly-selected",
} as const;

export const LAYER = {
  areaFill: "kly-area-fill",
  areaLine: "kly-area-line",
  rings: "kly-rings",
  badges: "kly-badges",
  closures: "kly-closures",
  lifted: "kly-lifted",
  selected: "kly-selected",
} as const;

/** Layers a tap or hover can land on. */
export const INTERACTIVE = [LAYER.rings, LAYER.badges, LAYER.closures];

/** Past this zoom every place stands on its own. */
export const CLUSTER_MAX_ZOOM = 14;
/** Wide enough that two rings side by side don't touch. */
export const CLUSTER_RADIUS = 64;
/** A list this short, like one page of search results, shows every place on its own. */
export const FEW_PLACES = 50;
/** From here in there's room to write out "Closed". Further out a closure is a black dot. */
export const CLOSED_WORD_ZOOM = 13;

/** How the places group on the map. */
export function clustering(places: number) {
  return { cluster: places > FEW_PLACES, clusterRadius: CLUSTER_RADIUS, clusterMaxZoom: CLUSTER_MAX_ZOOM };
}

/** Seattle, the contract's default view when we don't know where someone is. */
export const DEFAULT_VIEW = { center: [-122.3321, 47.6062] as [number, number], zoom: 12 };
/** How close to zoom when opening the map on one place. */
export const PLACE_ZOOM = 16;

export type PinColors = {
  A: string;
  B: string;
  C: string;
  D: string;
  NEW: string;
  onA: string;
  onB: string;
  onC: string;
  onD: string;
  onNEW: string;
  closure: string;
  onClosure: string;
  /** White, around every pin and inside every ring. */
  paper: string;
  ink: string;
};

/** Matches tokens.css. The map reads the live tokens, these are the fallback. */
export const DEFAULT_COLORS: PinColors = {
  A: "#0b7643",
  B: "#98be49",
  C: "#d3721e",
  D: "#cc243d",
  NEW: "#c3c9d0",
  onA: "#ffffff",
  onB: "#14171b",
  onC: "#14171b",
  onD: "#ffffff",
  onNEW: "#14171b",
  closure: "#14171b",
  onClosure: "#ffffff",
  paper: "#ffffff",
  ink: "#14171b",
};

// ---- Pin images ----

export type PinImage = {
  name: string;
  kind: "letter" | "none" | "closedDot" | "closedWord";
  tier: string;
  /** Size in CSS pixels, with the white edge. */
  width: number;
  height: number;
  selected: boolean;
};

const LETTER_SIZE = 30;
/** Places with no letter have less to say, so they sit back a little. */
const NONE_SIZE = 22;
const SELECTED_SIZE = 46;
const CLOSED_DOT = 22;
const CLOSED_WORD = { width: 64, height: 28 };
const CLOSED_SELECTED = { width: 88, height: 40 };

const TIERS = ["A", "B", "C", "D", "NEW", "UNRATED"] as const;
const isLetter = (tier: string) => tier.length === 1;

export const imageName = (tier: string, selected = false) =>
  `${selected ? "kly-sel" : "kly-pin"}-${tier}`;
export const CLOSED_IMAGE = "kly-pin-closed";
export const CLOSED_DOT_IMAGE = "kly-pin-closed-dot";
export const CLOSED_SELECTED_IMAGE = "kly-sel-closed";

export function pinImages(): PinImage[] {
  const letters = [false, true].flatMap((selected) =>
    TIERS.map((tier): PinImage => {
      const size = selected ? SELECTED_SIZE : isLetter(tier) ? LETTER_SIZE : NONE_SIZE;
      return { name: imageName(tier, selected), kind: isLetter(tier) ? "letter" : "none", tier, width: size, height: size, selected };
    }),
  );
  const closed = { tier: "closed", selected: false };
  return [
    ...letters,
    { ...closed, name: CLOSED_DOT_IMAGE, kind: "closedDot", width: CLOSED_DOT, height: CLOSED_DOT },
    { ...closed, name: CLOSED_IMAGE, kind: "closedWord", ...CLOSED_WORD },
    { ...closed, name: CLOSED_SELECTED_IMAGE, kind: "closedWord", ...CLOSED_SELECTED, selected: true },
  ];
}

// ---- Sources ----

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** `places` is how many there will be, which decides if they group. */
export function sources(data: MapData, attribution: string, places = Infinity): Record<string, GeoJSONSourceSpecification> {
  return {
    [SOURCE.places]: {
      type: "geojson",
      data: data.places as FeatureCollection,
      ...clustering(places),
      // A stack counts as every place in it, so a ring shows real numbers.
      clusterProperties: Object.fromEntries(["n", ...MIX_KEYS].map((k) => [k, ["+", ["get", k]]])),
      attribution,
    },
    [SOURCE.closures]: { type: "geojson", data: data.closures as FeatureCollection },
    [SOURCE.lifted]: { type: "geojson", data: EMPTY },
    [SOURCE.selected]: { type: "geojson", data: EMPTY },
  };
}

// ---- Layers ----

const isGroup = ["any", ["has", "point_count"], ["has", "stack"]] as ExpressionSpecification;
const isPlace = ["all", ["!", ["has", "point_count"]], ["has", "pid"]] as ExpressionSpecification;
/** The same name ringName makes, so the ring gets drawn when the map first asks for it. */
const ringImage = [
  "concat",
  "kly-ring",
  ...MIX_KEYS.flatMap((k) => ["|", ["to-string", ["get", k]]]),
] as unknown as ExpressionSpecification;
/** Every pin is drawn, even where they overlap. */
const ALWAYS = { "icon-allow-overlap": true, "icon-ignore-placement": true } as const;

export function pinLayers(): LayerSpecification[] {
  return [
    {
      id: LAYER.badges,
      type: "symbol",
      source: SOURCE.places,
      filter: isPlace,
      layout: { ...ALWAYS, "icon-image": ["concat", "kly-pin-", ["get", "tier"]], "symbol-sort-key": ["get", "order"] },
    },
    {
      id: LAYER.rings,
      type: "symbol",
      source: SOURCE.places,
      filter: isGroup,
      layout: { ...ALWAYS, "icon-image": ringImage, "symbol-sort-key": ["get", "n"] },
    },
    {
      id: LAYER.closures,
      type: "symbol",
      source: SOURCE.closures,
      layout: { ...ALWAYS, "icon-image": ["step", ["zoom"], CLOSED_DOT_IMAGE, CLOSED_WORD_ZOOM, CLOSED_IMAGE] },
    },
    // Drawn with the selected image, so it lifts at once (the brief: no animation needed)
    {
      id: LAYER.lifted,
      type: "symbol",
      source: SOURCE.lifted,
      layout: { ...ALWAYS, "icon-image": ["get", "image"], "icon-size": ["coalesce", ["get", "size"], 1] },
    },
    {
      id: LAYER.selected,
      type: "symbol",
      source: SOURCE.selected,
      layout: { ...ALWAYS, "icon-image": ["get", "image"] },
    },
  ];
}

// ---- Taps ----

/** A pin near a tap, in screen pixels from it. */
export type TapTarget = {
  layer: string;
  /** How bad the letter is. Worse ones draw on top. */
  order?: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
};

/** What draws on top where pins overlap: closures, then rings, then the worst letter. */
const level = (t: TapTarget) =>
  t.layer === LAYER.closures ? 1000 : t.layer === LAYER.rings ? 100 : (t.order ?? 0);

/** How big a pin is drawn, so a tap can tell on it from beside it. */
export function drawnSize(layer: string, { tier = "NEW", n = 0, zoom }: { tier?: string; n?: number; zoom: number }) {
  if (layer === LAYER.closures) return zoom < CLOSED_WORD_ZOOM ? square(CLOSED_DOT) : CLOSED_WORD;
  if (layer === LAYER.rings) return square(ringSize(n));
  return square(isLetter(tier) ? LETTER_SIZE : NONE_SIZE);
}

const square = (size: number) => ({ width: size, height: size });

/**
 * Which pin a tap meant. MapLibre lists overlapping symbols in data order, not in the order they're
 * drawn, so its first answer can be the pin underneath. A pin under the finger wins over one
 * beside it, then the one drawn on top, then the nearest.
 */
export function pickTarget<T extends TapTarget>(targets: T[]): T | null {
  const on = (t: T) => Math.abs(t.dx) <= t.width / 2 && Math.abs(t.dy) <= t.height / 2;
  const far = (t: T) => Math.hypot(t.dx, t.dy);
  return (
    [...targets].sort(
      (a, b) => Number(on(b)) - Number(on(a)) || (on(a) ? level(b) - level(a) : 0) || far(a) - far(b),
    )[0] ?? null
  );
}

/** An area's outline. Gray, so the pins keep the color. Sits under every pin. */
export function outlineLayers(c: PinColors = DEFAULT_COLORS): LayerSpecification[] {
  return [
    {
      id: LAYER.areaFill,
      type: "fill",
      source: SOURCE.area,
      paint: { "fill-color": c.ink, "fill-opacity": 0.05 },
    },
    {
      id: LAYER.areaLine,
      type: "line",
      source: SOURCE.area,
      layout: { "line-join": "round" },
      paint: { "line-color": c.ink, "line-opacity": 0.55, "line-width": 1.5 },
    },
  ];
}

/** The one feature the selected layer draws. */
export function selectedFeature(pin: { id: string; lat: number; lng: number; tier: string; recentlyClosed: boolean }): FeatureCollection<Point, { pid: string; image: string }> {
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [pin.lng, pin.lat] },
        properties: {
          pid: pin.id,
          image: pin.recentlyClosed ? CLOSED_SELECTED_IMAGE : imageName(pin.tier, true),
        },
      },
    ],
  };
}

/** A store's counters lift together, as the ring they make. */
export function liftedFeature(pins: readonly Pin[]): FeatureCollection {
  const [first] = pins;
  if (!first) return NO_SELECTION;
  if (pins.length === 1) return selectedFeature(first);
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [first.lng, first.lat] },
        properties: { image: ringName(mixOf(pins)), size: 1.25 },
      },
    ],
  };
}

export const NO_SELECTION = EMPTY;

/** How far from an edge a place has to be to count as on screen. */
const VIEW_MARGIN = 32;

/**
 * Whether a point on the map is in the part people can see: right of the results panel's edge
 * (`left`), and not hard against any edge.
 */
export function inView(at: { x: number; y: number }, size: { width: number; height: number }, left: number): boolean {
  return (
    at.x > left + VIEW_MARGIN &&
    at.x < size.width - VIEW_MARGIN &&
    at.y > VIEW_MARGIN &&
    at.y < size.height - VIEW_MARGIN
  );
}
