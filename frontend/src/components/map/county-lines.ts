// The county borders on the map: a line around each county, its name just inside the line, and a
// quiet shade over everything else when someone picks a county. A county we're still working on has
// its own line, and words inside it that say so. Pure, so it's tested without a map.
import type { Feature, FeatureCollection, MultiPolygon, Position } from "geojson";
import { countyInProgress } from "@/lib/copy";
import { type Bounds, boundsOf, inArea } from "@/lib/geo";
import type { BoundaryFeature, InProgressFeature } from "@/lib/types";

export type CountyProps = {
  kind: "line" | "progress" | "shade" | "name" | "note";
  name?: string;
  /** Which side of its point a name goes on, so it always sits in its own county. */
  anchor?: string;
  /** The order names get their spots in, so neighbors take turns along the border they share. */
  turn?: number;
  /** Picked in the filters. */
  on?: boolean;
  /** Another county is picked. */
  off?: boolean;
  /** The zoom a note starts at, so there are more of them the closer you get. */
  from?: number;
};

/** How far apart the spots for a name are, in km. The map leaves out the ones that don't fit. */
const NAME_EVERY = 3;
/** How much of the border, either way, decides which direction it runs at a name. In km. */
const NAME_REACH = 1.2;
const KM_PER_DEGREE = 111.32;
/** How far apart the notes inside a county in progress are up close, in km. */
const NOTE_EVERY = 5;
/** The zoom all of those show at. Each step out from there leaves half as many across. */
const NOTE_ZOOM = 12;
const NOTE_STEPS = 4;

/** The map from edge to edge. The picked counties are cut out of it. */
const WORLD: Position[] = [
  [-180, -85],
  [180, -85],
  [180, 85],
  [-180, 85],
  [-180, -85],
];

/** Text anchors by where the county is from its border, counterclockwise from the east. */
const ANCHORS = ["left", "bottom-left", "bottom", "bottom-right", "right", "top-right", "top", "top-left"];

/** Every separate piece of a county, like the mainland and Vashon Island, without its holes. */
function pieces(area: Pick<BoundaryFeature, "geometry">): Position[][] {
  const { type, coordinates } = area.geometry as { type: string; coordinates: unknown[] };
  const polygons = (type === "Polygon" ? [coordinates] : coordinates) as Position[][][];
  return polygons.flatMap(([outer]) => (outer ? [outer] : []));
}

/** What to draw with the borders turned off: only the counties picked in the filters. */
export function pickedCounties(areas: readonly BoundaryFeature[], picked: readonly string[]): BoundaryFeature[] {
  return areas.filter((a) => picked.includes(a.properties.jurisdiction ?? ""));
}

export function countyLines(
  areas: readonly BoundaryFeature[],
  picked: readonly string[] = [],
  inProgress: readonly InProgressFeature[] = [],
): FeatureCollection<Feature["geometry"], CountyProps> {
  const on = new Set(pickedCounties(areas, picked));
  const isOn = (a: BoundaryFeature) => on.has(a);
  const cutOut = [...on].flatMap(pieces);
  const any = cutOut.length > 0;

  const features: Feature<Feature["geometry"], CountyProps>[] = [];
  if (any) {
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [WORLD, ...cutOut] },
      properties: { kind: "shade" },
    });
  }
  for (const area of areas) {
    const { name } = area.properties;
    const state = { on: isOn(area), off: any && !isOn(area) };
    features.push({
      type: "Feature",
      geometry: area.geometry as unknown as MultiPolygon,
      properties: { kind: "line", name, ...state },
    });
    for (const [turn, { at, anchor }] of pieces(area).flatMap(nameSpots).entries()) {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: at },
        properties: { kind: "name", name, anchor, turn, ...state },
      });
    }
  }
  for (const area of inProgress) {
    const name = countyInProgress(area.properties.name);
    const state = { on: false, off: any };
    features.push({
      type: "Feature",
      geometry: area.geometry as unknown as MultiPolygon,
      properties: { kind: "progress", name, ...state },
    });
    for (const { at, from } of noteSpots(area)) {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: at },
        properties: { kind: "note", name, from, ...state },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

/**
 * Spots all over a county for the note that we're working on it, and the zoom each one starts at.
 * It has no pins yet, so wherever someone looks in it, the note is what explains that.
 */
export function noteSpots(area: Pick<InProgressFeature, "geometry">): { at: Position; from: number }[] {
  const box = boundsOf(pieces(area).flatMap((ring) => ring.map(([lng, lat]) => ({ lng: lng!, lat: lat! }))));
  if (!box) return [];
  const [[west, south], [east, north]] = box;
  const middle = [(west + east) / 2, (south + north) / 2] as const;
  const up = NOTE_EVERY / KM_PER_DEGREE;
  const across = up / Math.cos((middle[1] * Math.PI) / 180);
  const spots = [];
  const [columns, rows] = [Math.ceil((east - west) / 2 / across), Math.ceil((north - south) / 2 / up)];
  for (let x = -columns; x <= columns; x++) {
    for (let y = -rows; y <= rows; y++) {
      const [lng, lat] = [middle[0] + x * across, middle[1] + y * up];
      if (!inArea(area.geometry, { lng, lat })) continue;
      let steps = 0;
      while (steps < NOTE_STEPS && x % 2 ** (steps + 1) === 0 && y % 2 ** (steps + 1) === 0) steps++;
      spots.push({ at: [lng, lat], from: steps === NOTE_STEPS ? 0 : NOTE_ZOOM - steps });
    }
  }
  return spots;
}

/** Spots along a border for the county's name, each with the side of the line the county is on. */
export function nameSpots(ring: Position[]): { at: Position; anchor: string }[] {
  // Flat km are close enough at this size
  const wide = KM_PER_DEGREE * Math.cos(((ring[0]?.[1] ?? 0) * Math.PI) / 180);
  const flat = ring.map(([x, y]) => [x! * wide, y! * KM_PER_DEGREE] as [number, number]);
  const along = [0];
  for (let i = 1; i < flat.length; i++) {
    along.push(along[i - 1]! + Math.hypot(flat[i]![0] - flat[i - 1]![0], flat[i]![1] - flat[i - 1]![1]));
  }
  const length = along.at(-1)!;
  // A ring drawn counterclockwise has its inside on the left
  const turn = Math.sign(flat.reduce((sum, [x, y], i) => sum + x * (flat[i + 1] ?? flat[0]!)[1] - (flat[i + 1] ?? flat[0]!)[0] * y, 0));

  const spot = (distance: number): [number, number] => {
    const d = ((distance % length) + length) % length;
    let i = along.findIndex((a) => a > d);
    if (i < 1) i = along.length - 1;
    const share = (d - along[i - 1]!) / (along[i]! - along[i - 1]! || 1);
    const [a, b] = [flat[i - 1]!, flat[i]!];
    return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
  };

  const spots = [];
  for (let d = NAME_EVERY / 2; d < length; d += NAME_EVERY) {
    const [back, here, ahead] = [spot(d - NAME_REACH), spot(d), spot(d + NAME_REACH)];
    // A quarter turn from the way the border runs, toward the county
    const inward = Math.atan2((ahead[0] - back[0]) * turn, -(ahead[1] - back[1]) * turn);
    const eighth = (Math.round(inward / (Math.PI / 4)) + 8) % 8;
    spots.push({ at: [here[0] / wide, here[1] / KM_PER_DEGREE], anchor: ANCHORS[eighth]! });
  }
  return spots;
}

/** The box around the picked counties, or null when none of them has an outline. */
export function countyBounds(areas: readonly BoundaryFeature[], picked: readonly string[]): Bounds | null {
  const boxes = areas.filter((a) => picked.includes(a.properties.jurisdiction ?? "")).map((a) => a.bbox);
  if (boxes.length === 0) return null;
  return [
    [Math.min(...boxes.map((b) => b[0]!)), Math.min(...boxes.map((b) => b[1]!))],
    [Math.max(...boxes.map((b) => b[2]!)), Math.max(...boxes.map((b) => b[3]!))],
  ];
}
