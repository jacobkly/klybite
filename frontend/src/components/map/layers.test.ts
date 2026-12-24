import { describe, expect, it } from "vitest";
import { buildMapData } from "@/lib/map-data";
import {
  BADGE_ZOOM,
  CLOSED_IMAGE,
  CLOSED_SELECTED_IMAGE,
  DOT_RADIUS,
  FULL_MAP,
  LAYER,
  SOURCE,
  drawnSize,
  imageName,
  inView,
  pickTarget,
  pinDetail,
  pinImages,
  pinLayers,
  selectedFeature,
  sources,
} from "./layers";

describe("pin layers", () => {
  const layers = pinLayers();
  const ids = layers.map((l) => l.id);

  it("draws closures above every other pin and the selection above all", () => {
    expect(ids.indexOf(LAYER.closures)).toBeGreaterThan(ids.indexOf(LAYER.badges));
    expect(ids.indexOf(LAYER.closures)).toBeGreaterThan(ids.indexOf(LAYER.dots));
    expect(ids.indexOf(LAYER.closures)).toBeGreaterThan(ids.indexOf(LAYER.clusters));
    expect(ids.at(-1)).toBe(LAYER.selected);
  });

  it("lifts a hovered result's pin above the rest, just under the selection", () => {
    expect(ids.at(-2)).toBe(LAYER.lifted);
    expect(layers.find((l) => l.id === LAYER.lifted)).toMatchObject({ source: SOURCE.lifted });
    expect(Object.keys(sources(buildMapData([]), ""))).toContain(SOURCE.lifted);
  });

  it("shows dots far out and letter badges from neighborhood zoom", () => {
    const dots = layers.find((l) => l.id === LAYER.dots);
    const badges = layers.find((l) => l.id === LAYER.badges);
    expect(dots?.maxzoom).toBe(BADGE_ZOOM);
    expect(badges?.minzoom).toBe(BADGE_ZOOM);
    expect(DOT_RADIUS.A! * 2).toBe(8);
    expect(DOT_RADIUS.D! * 2).toBe(12);
    expect(DOT_RADIUS.NEW).toBeLessThan(DOT_RADIUS.A!);
  });

  it("shows closures at every zoom", () => {
    const closures = layers.find((l) => l.id === LAYER.closures);
    expect(closures?.minzoom).toBeUndefined();
    expect(closures?.maxzoom).toBeUndefined();
    expect(closures && "source" in closures && closures.source).toBe(SOURCE.closures);
  });
});

describe("pin sources", () => {
  const data = buildMapData([
    { id: "a", lat: 1, lng: 1, tier: "A", nativeRank: 1, type: null, recentlyClosed: false },
    { id: "x", lat: 2, lng: 2, tier: "D", nativeRank: 4, type: null, recentlyClosed: true },
  ]);
  const s = sources(data, "King County");

  it("draws each place on its own when a map only has a list's worth", () => {
    const few = pinDetail(24);
    expect(sources(data, "", few)[SOURCE.places]?.cluster).toBeFalsy();
    const at = (id: string) => pinLayers(undefined, few).find((l) => l.id === id);
    // Letters from the start, so nothing relies on color
    expect(at(LAYER.badges)?.minzoom).toBe(0);
    expect(at(LAYER.dots)?.maxzoom).toBe(0);
    // A chain: dots, then letters. A city: clusters, like the full map.
    expect(pinDetail(291)).toEqual({ cluster: false, badgeZoom: BADGE_ZOOM });
    expect(pinDetail(4902)).toEqual(FULL_MAP);
    // A tablet's small map has no room for a whole chain, but a short list still fits.
    expect(pinDetail(291, true)).toEqual(FULL_MAP);
    expect(pinDetail(24, true)).toEqual(few);
  });

  it("clusters places but never closures", () => {
    expect(s[SOURCE.places]?.cluster).toBe(true);
    expect(s[SOURCE.closures]?.cluster).toBeFalsy();
  });

  it("credits the data source on the map", () => {
    expect(s[SOURCE.places]?.attribution).toBe("King County");
  });
});

describe("pin images", () => {
  const images = Object.fromEntries(pinImages().map((i) => [i.name, i]));

  it("sizes badges like the brief: A calm, B to D bigger, NEW and UNRATED small", () => {
    expect(images[imageName("A")]?.size).toBe(22);
    for (const t of ["B", "C", "D"]) expect(images[imageName(t)]?.size).toBe(28);
    expect(images[imageName("NEW")]?.size).toBeLessThan(22);
    expect(images[imageName("UNRATED")]?.kind).toBe("none");
  });

  it("never makes a closure small", () => {
    expect(images[CLOSED_IMAGE]?.size).toBeGreaterThanOrEqual(28);
    expect(images[CLOSED_IMAGE]?.kind).toBe("closed");
  });

  it("grows the selected pin about 1.2 times", () => {
    expect(images[imageName("A", true)]?.size).toBe(26);
    expect(images[imageName("D", true)]?.size).toBe(34);
    expect(images[CLOSED_SELECTED_IMAGE]?.size).toBe(36);
  });

  it("picks the selected image for a pin", () => {
    const pin = { id: "a", lat: 1, lng: 2, tier: "B", recentlyClosed: false };
    expect(selectedFeature(pin).features[0]?.properties.image).toBe("kly-sel-B");
    expect(selectedFeature({ ...pin, recentlyClosed: true }).features[0]?.properties.image).toBe(
      CLOSED_SELECTED_IMAGE,
    );
    expect(selectedFeature(pin).features[0]?.geometry.coordinates).toEqual([2, 1]);
  });
});

describe("inView", () => {
  const size = { width: 1000, height: 800 };

  it("is true for a point in the open part of the map", () => {
    expect(inView({ x: 600, y: 400 }, size, 400)).toBe(true);
  });

  it("is false under the results panel or near an edge", () => {
    expect(inView({ x: 300, y: 400 }, size, 400)).toBe(false);
    expect(inView({ x: 420, y: 400 }, size, 400)).toBe(false);
    expect(inView({ x: 990, y: 400 }, size, 400)).toBe(false);
    expect(inView({ x: 600, y: 10 }, size, 400)).toBe(false);
    expect(inView({ x: 600, y: 790 }, size, 400)).toBe(false);
  });
});

describe("which pin a tap means", () => {
  const at = (id: string, tier: string, order: number, dx: number, dy = 0, layer: string = LAYER.badges) => ({
    id,
    layer,
    tier,
    order,
    dx,
    dy,
    size: drawnSize(layer, tier),
  });

  it("picks the pin drawn on top, whatever order the map lists them in", () => {
    const a = at("a", "A", 2, 2);
    const d = at("d", "D", 5, 9);
    expect(pickTarget([a, d])?.id).toBe("d");
    expect(pickTarget([d, a])?.id).toBe("d");
  });

  it("prefers a pin under the finger over a worse one beside it", () => {
    expect(pickTarget([at("d", "D", 5, 19), at("a", "A", 2, 4)])?.id).toBe("a");
  });

  it("puts a closure above everything", () => {
    const closed = at("x", "D", 0, 10, 0, LAYER.closures);
    expect(pickTarget([at("d", "D", 5, 1), closed])?.id).toBe("x");
  });

  it("takes the nearest when the tap lands beside them all", () => {
    expect(pickTarget([at("d", "D", 5, 18), at("a", "A", 2, 13)])?.id).toBe("a");
    expect(pickTarget([])).toBeNull();
  });
});
