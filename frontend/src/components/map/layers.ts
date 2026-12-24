// Pin layers for the map. Pure data, so the drawing rules from the brief are tested without a map.
//
// Draw order, bottom to top: clusters and stacks, dots (far out), letter badges (close in),
// recent closures, then the selected pin. Closures never cluster and always sit on top.
import type {
  ExpressionSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
} from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import type { MapData } from "@/lib/map-data";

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
  clusters: "kly-clusters",
  clusterCount: "kly-cluster-count",
  dots: "kly-dots",
  badges: "kly-badges",
  closures: "kly-closures",
  lifted: "kly-lifted",
  selected: "kly-selected",
} as const;

/** Layers a tap or hover can land on. */
export const INTERACTIVE = [LAYER.clusters, LAYER.dots, LAYER.badges, LAYER.closures];

/** Dots turn into letter badges from about neighborhood zoom. */
export const BADGE_ZOOM = 14;
/** Past this zoom every place stands on its own. */
export const CLUSTER_MAX_ZOOM = 12;
export const CLUSTER_RADIUS = 36;

/** How much the pins simplify when the map is zoomed out. */
export type PinDetail = { cluster: boolean; badgeZoom: number };
/** The full map, with every place in the county. */
export const FULL_MAP: PinDetail = { cluster: true, badgeZoom: BADGE_ZOOM };

/**
 * The map beside a list has far fewer places, so it can show more of each one. A short list is
 * all letter badges, a few hundred are dots until you zoom in, and a city clusters. A narrow map
 * has no room for a few hundred, so it clusters those too.
 */
export function pinDetail(places: number, narrow = false): PinDetail {
  const few = places <= 40;
  return { cluster: narrow ? !few : places > 400, badgeZoom: few ? 0 : BADGE_ZOOM };
}

/** Seattle, the contract's default view when we don't know where someone is. */
export const DEFAULT_VIEW = { center: [-122.3321, 47.6062] as [number, number], zoom: 12 };
/** How close to zoom when opening the map on one place. */
export const PLACE_ZOOM = 16;

export const FONT = ["Noto Sans Bold"];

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
  cluster: string;
  clusterText: string;
  clusterRing: string;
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
  cluster: "#ffffff",
  clusterText: "#14171b",
  clusterRing: "rgba(17, 20, 24, 0.22)",
};

// ---- Pin images ----

export type PinImage = {
  name: string;
  kind: "letter" | "none" | "closed";
  tier: string;
  /** Size in CSS pixels. */
  size: number;
  selected: boolean;
};

/** Badge sizes from the brief: A is calm, B to D stand out, closures are never small. */
export const BADGE_SIZE: Record<string, number> = { A: 22, B: 28, C: 28, D: 28, NEW: 12, UNRATED: 12 };
export const CLOSED_SIZE = 30;
export const SELECTED_SCALE = 1.2;
/** A selected NEW or UNRATED pin grows into a full hollow badge, so the tap clearly landed. */
const SELECTED_HOLLOW = 22;

const TIERS = ["A", "B", "C", "D", "NEW", "UNRATED"] as const;

export const imageName = (tier: string, selected = false) =>
  `${selected ? "kly-sel" : "kly-pin"}-${tier}`;
export const CLOSED_IMAGE = "kly-pin-closed";
export const CLOSED_SELECTED_IMAGE = "kly-sel-closed";

export function pinImages(): PinImage[] {
  const out: PinImage[] = [];
  for (const selected of [false, true]) {
    for (const tier of TIERS) {
      const letter = tier.length === 1;
      const base = BADGE_SIZE[tier]!;
      out.push({
        name: imageName(tier, selected),
        kind: letter ? "letter" : "none",
        tier,
        size: selected ? Math.round((letter ? base : SELECTED_HOLLOW) * SELECTED_SCALE) : base,
        selected,
      });
    }
    out.push({
      name: selected ? CLOSED_SELECTED_IMAGE : CLOSED_IMAGE,
      kind: "closed",
      tier: "closed",
      size: selected ? Math.round(CLOSED_SIZE * SELECTED_SCALE) : CLOSED_SIZE,
      selected,
    });
  }
  return out;
}

// ---- Sources ----

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

export function sources(
  data: MapData,
  attribution: string,
  { cluster }: PinDetail = FULL_MAP,
): Record<string, GeoJSONSourceSpecification> {
  return {
    [SOURCE.places]: {
      type: "geojson",
      data: data.places as FeatureCollection,
      ...(cluster && {
        cluster,
        clusterRadius: CLUSTER_RADIUS,
        clusterMaxZoom: CLUSTER_MAX_ZOOM,
        // A stack counts as every place in it, so the bubble shows real numbers.
        clusterProperties: { n: ["+", ["get", "n"]] },
      }),
      attribution,
    },
    [SOURCE.closures]: { type: "geojson", data: data.closures as FeatureCollection },
    [SOURCE.lifted]: { type: "geojson", data: EMPTY },
    [SOURCE.selected]: { type: "geojson", data: EMPTY },
  };
}

// ---- Layers ----

const tier = ["get", "tier"] as ExpressionSpecification;
const n = ["get", "n"] as ExpressionSpecification;
const isGroup = ["any", ["has", "point_count"], ["has", "stack"]] as ExpressionSpecification;
const isPlace = ["all", ["!", ["has", "point_count"]], ["has", "pid"]] as ExpressionSpecification;

/** Dot radius in pixels: A about 8 px across, B to D about 12, NEW and UNRATED small. */
export const DOT_RADIUS: Record<string, number> = { A: 4, B: 6, C: 6, D: 6, NEW: 3.5, UNRATED: 3.5 };

const byTier = (values: Record<string, string | number>, fallback: string | number) =>
  ["match", tier, ...Object.entries(values).flat(), fallback] as unknown as ExpressionSpecification;

/** "1234" reads as "1.2k" inside a bubble. */
const countLabel = [
  "case",
  [">=", n, 1000],
  ["concat", ["to-string", ["/", ["round", ["/", n, 100]], 10]], "k"],
  ["to-string", n],
] as ExpressionSpecification;

export function pinLayers(c: PinColors = DEFAULT_COLORS, { badgeZoom }: PinDetail = FULL_MAP): LayerSpecification[] {
  const hollow = ["match", tier, ["NEW", "UNRATED"], true, false] as ExpressionSpecification;
  return [
    {
      id: LAYER.clusters,
      type: "circle",
      source: SOURCE.places,
      filter: isGroup,
      paint: {
        "circle-color": c.cluster,
        "circle-radius": ["step", n, 13, 10, 16, 100, 20, 1000, 24],
        "circle-stroke-color": c.clusterRing,
        "circle-stroke-width": 1,
      },
    },
    {
      id: LAYER.clusterCount,
      type: "symbol",
      source: SOURCE.places,
      filter: isGroup,
      layout: {
        "text-field": countLabel,
        "text-font": FONT,
        "text-size": 12,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": c.clusterText },
    },
    {
      id: LAYER.dots,
      type: "circle",
      source: SOURCE.places,
      filter: isPlace,
      maxzoom: badgeZoom,
      layout: { "circle-sort-key": ["get", "order"] },
      paint: {
        "circle-radius": byTier(DOT_RADIUS, 3.5),
        "circle-color": byTier({ A: c.A, B: c.B, C: c.C, D: c.D }, c.NEW),
        "circle-stroke-color": ["case", hollow, c.onNEW, "#ffffff"],
        "circle-stroke-width": ["case", hollow, 1.5, 1],
      },
    },
    {
      id: LAYER.badges,
      type: "symbol",
      source: SOURCE.places,
      filter: isPlace,
      minzoom: badgeZoom,
      layout: {
        "icon-image": ["concat", "kly-pin-", tier],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "symbol-sort-key": ["get", "order"],
      },
    },
    {
      id: LAYER.closures,
      type: "symbol",
      source: SOURCE.closures,
      layout: {
        "icon-image": CLOSED_IMAGE,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 9, 0.8, BADGE_ZOOM, 1],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
    // Drawn with the selected image, so it lifts at once (the brief: no animation needed)
    {
      id: LAYER.lifted,
      type: "symbol",
      source: SOURCE.lifted,
      layout: {
        "icon-image": ["get", "image"],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
    {
      id: LAYER.selected,
      type: "symbol",
      source: SOURCE.selected,
      layout: {
        "icon-image": ["get", "image"],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
  ];
}

// ---- Taps ----

/** A pin near a tap, in screen pixels from it. */
export type TapTarget = { layer: string; tier?: string; order?: number; dx: number; dy: number; size: number };

/** What draws on top where pins overlap: closures, then groups, then the worst letter. */
const height = (t: TapTarget) =>
  t.layer === LAYER.closures ? 1000 : t.layer === LAYER.clusters ? -1 : (t.order ?? 0);

/** How wide a pin is drawn, so a tap can tell on it from beside it. */
export function drawnSize(layer: string, tier = "NEW"): number {
  if (layer === LAYER.closures) return CLOSED_SIZE;
  if (layer === LAYER.dots) return (DOT_RADIUS[tier] ?? 3.5) * 2;
  return BADGE_SIZE[tier] ?? BADGE_SIZE.NEW!;
}

/**
 * Which pin a tap meant. MapLibre lists overlapping symbols in data order, not in the order they're
 * drawn, so its first answer can be the pin underneath. A pin under the finger wins over one
 * beside it, then the one drawn on top, then the nearest.
 */
export function pickTarget<T extends TapTarget>(targets: T[]): T | null {
  const on = (t: T) => Math.max(Math.abs(t.dx), Math.abs(t.dy)) <= t.size / 2;
  const far = (t: T) => Math.hypot(t.dx, t.dy);
  return (
    [...targets].sort(
      (a, b) => Number(on(b)) - Number(on(a)) || (on(a) ? height(b) - height(a) : 0) || far(a) - far(b),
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
      paint: { "fill-color": c.clusterText, "fill-opacity": 0.05 },
    },
    {
      id: LAYER.areaLine,
      type: "line",
      source: SOURCE.area,
      layout: { "line-join": "round" },
      paint: { "line-color": c.clusterText, "line-opacity": 0.55, "line-width": 1.5 },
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
