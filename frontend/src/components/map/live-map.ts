// What every live map shares: loading MapLibre, the quiet basemap, the controls and the pins.
// Browser only.
import type {
  GeoJSONSource,
  Map as MapLibre,
  MapGeoJSONFeature,
  MapOptions,
  PointLike,
  StyleSpecification,
} from "maplibre-gl";
import type { Feature, FeatureCollection, Point } from "geojson";
import { MAP } from "@/lib/copy";
import { MIX_KEYS, type MapData, type Mix, type PlaceProps, buildMapData } from "@/lib/map-data";
import { BASEMAP_URL, type Style, quietStyle } from "@/lib/map-style";
import type { Pin } from "@/lib/pins";
import type { BoundaryFeature, InProgressFeature } from "@/lib/types";
import { countyLines } from "./county-lines";
import {
  DEFAULT_COLORS,
  INTERACTIVE,
  SOURCE,
  clustering,
  countyLayers,
  drawnSize,
  outlineLayers,
  pickTarget,
  pinLayers,
  liftedFeature,
  sources,
} from "./layers";
import { addPinImages, addRingImage, pinLook, signFont } from "./pin-images";

/** Taps get a little slack around each pin, so the small ones are easy to hit. */
const TAP_SLACK = 6;
const CREDIT = `<a href="/about">${MAP.credit.replace("&", "&amp;")}</a>`;
const WORKER_URL = "/vendor/maplibre-gl-worker.mjs";

type MapKit = { maplibre: typeof import("maplibre-gl"); style: Style; font: string };

/** Loads the map code, the basemap style and the badge font, all at once. */
export async function loadMapKit(): Promise<MapKit> {
  const font = signFont();
  const [maplibre, style] = await Promise.all([
    import("maplibre-gl"),
    fetch(BASEMAP_URL).then((r) => {
      if (!r.ok) throw new Error(`Basemap style failed with ${r.status}`);
      return r.json() as Promise<Style>;
    }),
    // The letters on the badges are drawn with the sign font, so wait for it.
    document.fonts?.load(`800 16px ${font}`).catch(() => undefined),
  ]);
  return { maplibre, style, font };
}

/** Far enough out to see all of Washington at once. */
const MIN_ZOOM = 6;

/** A flat, north-up map with the credit and zoom buttons. `view` says where it opens. */
export function createMap({ maplibre, style }: MapKit, container: HTMLElement, view: Partial<MapOptions>): MapLibre {
  // scripts/copy-map-worker.mjs puts this file in public/ before dev and build.
  maplibre.setWorkerUrl(WORKER_URL);
  const m = new maplibre.Map({
    minZoom: MIN_ZOOM,
    ...view,
    container,
    style: quietStyle(style) as unknown as StyleSpecification,
    maxZoom: 19,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
  });
  m.touchZoomRotate.disableRotation();
  m.keyboard.disableRotation();
  // Never compact: "© OpenStreetMap" stays visible on every screen size.
  m.addControl(new maplibre.AttributionControl({ compact: false }), "bottom-right");
  m.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
  return m;
}

/** Adds the pin images and layers, with no pins yet. Call it once the style has loaded. */
export function addPinLayers(m: MapLibre, font: string) {
  const look = pinLook(DEFAULT_COLORS, font);
  addPinImages(m, look);
  m.setMissingStyleImageResolver((name) => addRingImage(m, name, look));
  for (const [id, source] of Object.entries(sources(buildMapData([]), CREDIT))) m.addSource(id, source);
  for (const layer of pinLayers()) m.addLayer(layer);
}

/** Draws an area's outline. Add it before the pins, so they sit on top. */
export function addOutline(m: MapLibre, area: BoundaryFeature) {
  m.addSource(SOURCE.area, { type: "geojson", data: area as unknown as Feature });
  for (const layer of outlineLayers()) m.addLayer(layer);
}

/** The layers for the county borders, empty for now. Add them before the pins, so they sit under them. */
export function addCounties(m: MapLibre) {
  m.addSource(SOURCE.counties, { type: "geojson", data: countyLines([]) });
  for (const layer of countyLayers()) m.addLayer(layer);
}

export function drawCounties(
  m: MapLibre,
  areas: readonly BoundaryFeature[],
  picked: readonly string[],
  inProgress: readonly InProgressFeature[],
) {
  m.getSource<GeoJSONSource>(SOURCE.counties)?.setData(countyLines(areas, picked, inProgress));
}

export function drawPins(m: MapLibre, data: MapData) {
  const places = m.getSource<GeoJSONSource>(SOURCE.places);
  // A short list shows every place on its own, a long one groups them into rings.
  const groups = clustering(data.byId.size);
  if (places && places.getClusterOptions().cluster !== groups.cluster) void places.setClusterOptions(groups);
  places?.setData(data.places as FeatureCollection);
  m.getSource<GeoJSONSource>(SOURCE.closures)?.setData(data.closures as FeatureCollection);
}

/** Draws one pin bigger and on top, or a store's ring, or nothing. */
export function raisePin(m: MapLibre, layer: "lifted" | "selected", pins: readonly Pin[]) {
  m.getSource<GeoJSONSource>(SOURCE[layer])?.setData(liftedFeature(pins));
}

/** The pin or ring at a point on screen. */
export function featureAt(m: MapLibre, p: { x: number; y: number }): MapGeoJSONFeature | null {
  const box: [PointLike, PointLike] = [
    [p.x - TAP_SLACK, p.y - TAP_SLACK],
    [p.x + TAP_SLACK, p.y + TAP_SLACK],
  ];
  const near = m.queryRenderedFeatures(box, { layers: INTERACTIVE }).map((feature) => {
    const at = m.project((feature.geometry as Point).coordinates as [number, number]);
    const { tier, order, n, closed } = feature.properties as Partial<PlaceProps>;
    const layer = feature.layer.id;
    const size = drawnSize(layer, { tier, n, closed });
    return { feature, layer, order, dx: at.x - p.x, dy: at.y - p.y, ...size };
  });
  return pickTarget(near)?.feature ?? null;
}

/** What the pointer is on, a place or a ring, and where its card goes. */
export type Hover = {
  key: string;
  pin?: Pin;
  mix?: Mix;
  /** How many of a ring's places were closed recently. */
  closed?: number;
  x: number;
  y: number;
  /** From the middle of the pin to its card, in px. */
  lift: number;
  below: boolean;
};

/** Half the widest hover card, plus a little air. Keeps the card off the map's sides. */
const HOVER_HALF = 152;
/** A pin this close to the top gets its hover card below it. */
const HOVER_ROOM = 112;
const HOVER_GAP = 8;

/** The card for whatever `featureAt` found under the pointer. */
export function hoverAt(m: MapLibre, hit: MapGeoJSONFeature | null, byId: MapData["byId"] | undefined): Hover | null {
  if (!hit || !byId) return null;
  const { pid, stack, cluster_id: cluster, tier, n, closed } = hit.properties;
  const pin = pid ? byId.get(String(pid)) : undefined;
  if (pid && !pin) return null;
  const at = m.project(pin ? [pin.lng, pin.lat] : ((hit.geometry as Point).coordinates as [number, number]));
  const right = m.getContainer().clientWidth - HOVER_HALF;
  return {
    key: pin ? pin.id : `ring-${stack ?? cluster}`,
    pin,
    mix: pin ? undefined : (Object.fromEntries(MIX_KEYS.map((k) => [k, Number(hit.properties[k]) || 0])) as Mix),
    closed: pin ? undefined : Number(hit.properties.closed) || 0,
    x: right > HOVER_HALF ? Math.min(Math.max(at.x, HOVER_HALF), right) : (right + HOVER_HALF) / 2,
    y: at.y,
    lift: drawnSize(hit.layer.id, { tier, n, closed: Number(closed) }).height / 2 + HOVER_GAP,
    below: at.y < HOVER_ROOM,
  };
}

/** Zooms in until a cluster splits apart. */
export function openCluster(m: MapLibre, cluster: MapGeoJSONFeature) {
  const center = (cluster.geometry as Point).coordinates as [number, number];
  m.getSource<GeoJSONSource>(SOURCE.places)
    ?.getClusterExpansionZoom(Number(cluster.properties.cluster_id))
    .then((zoom) => m.easeTo({ center, zoom: zoom + 0.25 }))
    .catch(() => m.easeTo({ center, zoom: m.getZoom() + 2 }));
}
