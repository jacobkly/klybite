import type { Point, Polygon } from "geojson";
import { describe, expect, it } from "vitest";
import kingSample from "@samples/boundary-us-wa-king.json";
import snohomishSample from "@samples/boundary-us-wa-snohomish.json";
import { inArea } from "@/lib/geo";
import type { BoundaryFeature, InProgressFeature } from "@/lib/types";
import { countyBounds, countyLines, nameSpots, noteSpots, pickedCounties } from "./county-lines";
import { SOURCE, LAYER, countyLayers } from "./layers";

const king = kingSample.features[0] as unknown as BoundaryFeature;
const snohomish = snohomishSample.features[0] as unknown as BoundaryFeature;
const both = [king, snohomish];
/** As the API sends a county in progress: an outline without a box or counts. */
const coming = { ...snohomish, bbox: undefined } as unknown as InProgressFeature;
const of = (kind: string, picked: string[] = []) =>
  countyLines(both, picked).features.filter((f) => f.properties.kind === kind);

/** A step from a name's spot toward its text, in degrees. */
const TOWARD: Record<string, [number, number]> = {
  left: [1, 0],
  "bottom-left": [1, 1],
  bottom: [0, 1],
  "bottom-right": [-1, 1],
  right: [-1, 0],
  "top-right": [-1, -1],
  top: [0, -1],
  "top-left": [1, -1],
};

describe("pickedCounties", () => {
  it("keeps the county in the filters when the borders are off, and nothing without one", () => {
    expect(pickedCounties(both, [])).toEqual([]);
    expect(pickedCounties(both, ["us-wa-king"])).toEqual([king]);
  });
});

describe("countyLines", () => {
  it("draws nothing before the borders are here", () => {
    expect(countyLines([]).features).toEqual([]);
  });

  it("draws a line around each county, and shades nothing until one is picked", () => {
    expect(of("line").map((f) => f.properties)).toEqual([
      { kind: "line", name: "King County", on: false, off: false },
      { kind: "line", name: "Snohomish County", on: false, off: false },
    ]);
    expect(of("shade")).toEqual([]);
  });

  it("cuts the picked county out of the shade, islands too", () => {
    const [shade] = of("shade", ["us-wa-king"]);
    // The whole world, then the mainland and Vashon Island
    expect((shade!.geometry as Polygon).coordinates).toHaveLength(3);
    expect(of("line", ["us-wa-king"]).map((f) => [f.properties.on, f.properties.off])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("ignores a county it has no border for", () => {
    expect(countyLines(both, ["us-wa-pierce"])).toEqual(countyLines(both));
  });

  it("draws a county we're working on in its own way, and says so in words", () => {
    const { features } = countyLines([king], [], [coming]);
    expect(features.filter((f) => f.properties.kind === "progress").map((f) => f.properties)).toEqual([
      { kind: "progress", name: "Snohomish County\nIn progress", on: false, off: false },
    ]);
    expect(features.filter((f) => f.properties.kind === "line")).toHaveLength(1);
    const notes = features.filter((f) => f.properties.kind === "note");
    expect(new Set(notes.map((f) => f.properties.name))).toEqual(new Set(["Snohomish County\nIn progress"]));
    expect(features.some((f) => f.properties.kind === "name" && f.properties.name !== "King County")).toBe(false);
  });

  it("puts the notes inside the county, with more of them closer up", () => {
    const spots = noteSpots(coming);
    for (const { at } of spots) expect(inArea(snohomish.geometry, { lng: at[0]!, lat: at[1]! })).toBe(true);
    const at = (zoom: number) => spots.filter((s) => s.from <= zoom).length;
    expect(at(8)).toBeGreaterThan(0);
    expect(at(10)).toBeGreaterThan(at(8));
    expect(at(11)).toBeGreaterThan(at(10));
    expect(at(12)).toBe(spots.length);
  });

  it("never cuts a county we're working on out of the shade", () => {
    const { features } = countyLines([king], ["us-wa-king"], [coming]);
    const shade = features.find((f) => f.properties.kind === "shade")!;
    expect((shade.geometry as Polygon).coordinates).toHaveLength(3);
    expect(features.find((f) => f.properties.kind === "progress")!.properties.off).toBe(true);
  });

  it("puts each name inside its own county", () => {
    for (const area of both) {
      const names = of("name").filter((f) => f.properties.name === area.properties.name);
      expect(names.length).toBeGreaterThan(50);
      const inside = names.filter((f) => {
        const [lng, lat] = (f.geometry as Point).coordinates as [number, number];
        const [x, y] = TOWARD[f.properties.anchor!]!;
        return inArea(area.geometry, { lng: lng + x * 0.004, lat: lat + y * 0.004 });
      });
      // A few land on a tight bend of the shore, where no side is quite right
      expect(inside.length / names.length).toBeGreaterThan(0.9);
    }
  });

  it("finds the inside whichever way a border is drawn", () => {
    const square = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    const bottomSide = (ring: number[][]) => nameSpots(ring).find((s) => s.at[1] === 0 && s.at[0]! > 0.4 && s.at[0]! < 0.6);
    expect(bottomSide(square)?.anchor).toBe("bottom");
    expect(bottomSide([...square].reverse())?.anchor).toBe("bottom");
  });
});

describe("countyBounds", () => {
  it("holds every picked county", () => {
    expect(countyBounds(both, ["us-wa-king"])).toEqual([
      [king.bbox[0], king.bbox[1]],
      [king.bbox[2], king.bbox[3]],
    ]);
    const all = countyBounds(both, ["us-wa-king", "us-wa-snohomish"])!;
    expect(all[0][1]).toBe(king.bbox[1]);
    expect(all[1][1]).toBe(snohomish.bbox[3]);
    expect(countyBounds(both, ["us-wa-pierce"])).toBeNull();
  });
});

describe("county layers", () => {
  it("all read the one county source", () => {
    const layers = countyLayers();
    expect(layers.map((l) => l.id)).toEqual([LAYER.countyShade, LAYER.countyLine, LAYER.countyProgress, LAYER.countyNames, LAYER.countyNotes]);
    for (const l of layers) expect("source" in l && l.source).toBe(SOURCE.counties);
  });
});
