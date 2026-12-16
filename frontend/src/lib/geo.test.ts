import { describe, expect, it } from "vitest";
import outline from "@samples/area-zip-boundary.json";
import pins from "@samples/pins.json";
import { boundsOf, inArea } from "./geo";
import { decodePins } from "./pins";
import type { BoundaryFeature, Pins } from "./types";

const square = (x: number, y: number, size: number): [number, number][] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
];

describe("boundsOf", () => {
  it("finds the corners that hold every point", () => {
    expect(
      boundsOf([
        { lat: 47.6, lng: -122.3 },
        { lat: 47.5, lng: -122.1 },
        { lat: 47.7, lng: -122.4 },
      ]),
    ).toEqual([
      [-122.4, 47.5],
      [-122.1, 47.7],
    ]);
  });

  it("has nothing to show for no points", () => {
    expect(boundsOf([])).toBeNull();
  });
});

describe("inArea", () => {
  it("knows inside from outside", () => {
    const area = { type: "Polygon", coordinates: [square(0, 0, 10)] };
    expect(inArea(area, { lng: 5, lat: 5 })).toBe(true);
    expect(inArea(area, { lng: 15, lat: 5 })).toBe(false);
    expect(inArea(area, { lng: 5, lat: -1 })).toBe(false);
  });

  it("leaves out holes", () => {
    const area = { type: "Polygon", coordinates: [square(0, 0, 10), square(4, 4, 2)] };
    expect(inArea(area, { lng: 5, lat: 5 })).toBe(false);
    expect(inArea(area, { lng: 2, lat: 2 })).toBe(true);
  });

  it("checks every part of a split area", () => {
    const area = { type: "MultiPolygon", coordinates: [[square(0, 0, 1)], [square(10, 10, 1)]] };
    expect(inArea(area, { lng: 0.5, lat: 0.5 })).toBe(true);
    expect(inArea(area, { lng: 10.5, lat: 10.5 })).toBe(true);
    expect(inArea(area, { lng: 5, lat: 5 })).toBe(false);
  });

  it("finds a real ZIP's places", () => {
    const area = outline as unknown as BoundaryFeature;
    const inside = decodePins(pins as unknown as Pins).filter((p) => inArea(area.geometry, p));
    // 454 places have this ZIP in their address. Some have no pin, and a few sit on the edge.
    expect(inside.length).toBeGreaterThan(350);
    expect(inside.length).toBeLessThan(500);
  });
});
