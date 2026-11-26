import { describe, expect, it } from "vitest";
import { BASEMAP_URL, QUIET, quietStyle } from "./map-style";

const positronLike = () => ({
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "rgb(242,243,240)" } },
    { id: "park", type: "fill", source: "openmaptiles", "source-layer": "park", paint: { "fill-color": "gray" } },
    { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "gray" } },
    { id: "building", type: "fill", source: "openmaptiles", "source-layer": "building", minzoom: 12, paint: {} },
    { id: "highway-name-major", type: "symbol", source: "openmaptiles", paint: { "text-color": "#666" } },
    { id: "highway-shield-us-interstate", type: "symbol", source: "openmaptiles", paint: {} },
    { id: "airport", type: "symbol", source: "openmaptiles", paint: {} },
    { id: "poi_r1", type: "symbol", source: "openmaptiles", "source-layer": "poi", paint: {} },
    { id: "label_city", type: "symbol", source: "openmaptiles", paint: { "text-color": "#000" } },
  ],
});

describe("quietStyle", () => {
  it("uses OpenFreeMap with no key", () => {
    expect(BASEMAP_URL).toBe("https://tiles.openfreemap.org/styles/positron");
  });

  it("tints parks green and water blue", () => {
    const style = quietStyle(positronLike());
    const paint = (id: string) => style.layers.find((l) => l.id === id)?.paint;
    expect(paint("park")?.["fill-color"]).toBe(QUIET.park);
    expect(paint("water")?.["fill-color"]).toBe(QUIET.water);
  });

  it("drops shields, the airport label and any point of interest layer", () => {
    const ids = quietStyle(positronLike()).layers.map((l) => l.id);
    expect(ids).not.toContain("highway-shield-us-interstate");
    expect(ids).not.toContain("airport");
    expect(ids).not.toContain("poi_r1");
    expect(ids).toContain("label_city");
  });

  it("hides buildings until street level and mutes road names", () => {
    const style = quietStyle(positronLike());
    expect(style.layers.find((l) => l.id === "building")?.minzoom).toBe(15);
    expect(style.layers.find((l) => l.id === "highway-name-major")?.paint?.["text-color"]).toBe(QUIET.roadName);
  });

  it("leaves the input alone and tolerates a style with missing layers", () => {
    const input = positronLike();
    quietStyle(input);
    expect(input.layers).toHaveLength(9);
    expect(quietStyle({ version: 8, sources: {}, layers: [] }).layers).toEqual([]);
  });
});
