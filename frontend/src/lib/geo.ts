// Small geometry helpers for the maps. Pure, so they're tested without a map.

type Spot = { lat: number; lng: number };
type Ring = [number, number][];
type Outline = { type: string; coordinates: unknown[] };

/** South west and north east corners, in the order MapLibre takes them. */
export type Bounds = [[number, number], [number, number]];

/** The smallest box that holds every spot, or null when there are none. */
export function boundsOf(spots: readonly Spot[]): Bounds | null {
  if (spots.length === 0) return null;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { lat, lng } of spots) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [
    [west, south],
    [east, north],
  ];
}

/** Counts how often a line going east from the spot crosses the ring. Odd means inside. */
function inRing(ring: Ring, { lat, lng }: Spot): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a spot is inside an area's outline. Holes don't count as inside. */
export function inArea(area: Outline, spot: Spot): boolean {
  const polygons = (area.type === "Polygon" ? [area.coordinates] : area.coordinates) as Ring[][];
  return polygons.some(([outer, ...holes]) => {
    return outer !== undefined && inRing(outer, spot) && !holes.some((hole) => inRing(hole, spot));
  });
}
