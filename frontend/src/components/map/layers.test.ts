import { describe, expect, it } from "vitest";
import { buildMapData, mixOf } from "@/lib/map-data";
import {
  CLOSED_DOT_IMAGE,
  CLOSED_IMAGE,
  CLOSED_OWN_ZOOM,
  CLOSED_SELECTED_IMAGE,
  FEW_PLACES,
  LAYER,
  SOURCE,
  clustering,
  drawnSize,
  imageName,
  inView,
  liftedFeature,
  pickTarget,
  pinImages,
  pinLayers,
  selectedFeature,
  sources,
} from "./layers";
import { ringName } from "./rings";

/** Works out the few kinds of map expression the ring's image uses. */
function read(e: unknown, zoom: number, props: Record<string, number>): unknown {
  if (!Array.isArray(e)) return e;
  const [op, ...args] = e;
  const at = (i: number) => read(args[i], zoom, props);
  if (op === "step") return zoom < args[2] ? at(1) : at(3);
  if (op === "concat") return args.map((_, i) => at(i)).join("");
  if (op === "case") return at(0) ? at(1) : at(2);
  if (op === ">") return Number(at(0)) > Number(at(1));
  if (op === "get") return props[args[0]];
  if (op === "to-string") return String(at(0));
  throw new Error(`Unknown expression ${op}`);
}

describe("pin layers", () => {
  const layers = pinLayers();
  const ids = layers.map((l) => l.id);

  it("draws closures above every other pin and the selection above all", () => {
    expect(ids).toEqual([LAYER.badges, LAYER.rings, LAYER.closures, LAYER.lifted, LAYER.selected]);
    expect(Object.keys(sources(buildMapData([]), ""))).toContain(SOURCE.lifted);
  });

  it("shows every kind of pin at every zoom, and a closure's own sign only up close", () => {
    for (const l of layers) {
      expect(l.minzoom).toBe(l.id === LAYER.closures ? CLOSED_OWN_ZOOM : undefined);
      expect(l.maxzoom).toBeUndefined();
    }
  });

  it("names a ring's image the way the ring drawer reads it", () => {
    const rings = layers.find((l) => l.id === LAYER.rings);
    const image = rings?.type === "symbol" ? rings.layout?.["icon-image"] : null;
    const mix = { A: 9, B: 3, C: 0, D: 1, NEW: 2 };
    const name = (zoom: number, closed: number) => read(image, zoom, { ...mix, closed });
    expect(name(CLOSED_OWN_ZOOM - 1, 0)).toBe(ringName(mix));
    expect(name(CLOSED_OWN_ZOOM - 1, 2)).toBe(ringName(mix, true));
    // Up close the closure has its own sign, so the ring doesn't repeat it
    expect(name(CLOSED_OWN_ZOOM, 2)).toBe(ringName(mix));
  });
});

describe("pin sources", () => {
  const data = buildMapData([
    { id: "a", lat: 1, lng: 1, tier: "A", nativeRank: 1, type: null, recentlyClosed: false },
    { id: "x", lat: 2, lng: 2, tier: "D", nativeRank: 4, type: null, recentlyClosed: true },
  ]);
  const s = sources(data, "King County");

  it("draws each place on its own when there's only a list's worth", () => {
    expect(clustering(FEW_PLACES).cluster).toBe(false);
    expect(clustering(FEW_PLACES + 1).cluster).toBe(true);
  });

  it("groups places but never the closures' own signs", () => {
    expect(s[SOURCE.places]?.cluster).toBe(true);
    expect(s[SOURCE.closures]?.cluster).toBeFalsy();
  });

  it("adds up each letter for the rings", () => {
    expect(Object.keys(s[SOURCE.places]?.clusterProperties ?? {})).toEqual(["n", "closed", "A", "B", "C", "D", "NEW"]);
  });

  it("credits the data source on the map", () => {
    expect(s[SOURCE.places]?.attribution).toBe("King County");
  });
});

describe("pin images", () => {
  const images = Object.fromEntries(pinImages().map((i) => [i.name, i]));

  it("gives every letter the same size, and no letter a smaller one", () => {
    for (const t of ["A", "B", "C", "D"]) expect(images[imageName(t)]).toMatchObject({ kind: "letter", width: 30 });
    for (const t of ["NEW", "UNRATED"]) expect(images[imageName(t)]).toMatchObject({ kind: "none", width: 22 });
  });

  it("writes closed out up close, and marks it from far away", () => {
    expect(images[CLOSED_IMAGE]?.kind).toBe("closedWord");
    expect(images[CLOSED_DOT_IMAGE]?.kind).toBe("closedDot");
  });

  it("makes the chosen pin big enough to cover the one under it", () => {
    for (const t of ["A", "D", "NEW"]) expect(images[imageName(t, true)]?.width).toBeGreaterThan(40);
    expect(images[CLOSED_SELECTED_IMAGE]!.width).toBeGreaterThan(images[CLOSED_IMAGE]!.width);
    expect(images[CLOSED_SELECTED_IMAGE]!.height).toBeGreaterThan(images[CLOSED_IMAGE]!.height);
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

describe("liftedFeature", () => {
  const pin = (id: string, tier: "A" | "B") =>
    ({ id, lat: 1, lng: 2, tier, nativeRank: 1, type: "restaurant", recentlyClosed: false }) as const;

  it("lifts nothing, one pin, or the ring of a store", () => {
    expect(liftedFeature([]).features).toEqual([]);
    expect(liftedFeature([pin("a", "B")])).toEqual(selectedFeature(pin("a", "B")));
    const { features } = liftedFeature([pin("a", "A"), pin("b", "A"), pin("c", "B")]);
    expect(features).toHaveLength(1);
    expect(features[0]?.geometry).toEqual({ type: "Point", coordinates: [2, 1] });
    expect(features[0]?.properties?.image).toBe(ringName(mixOf([pin("a", "A"), pin("b", "A"), pin("c", "B")])));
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
  const at = (id: string, tier: string, order: number, dx: number, layer: string = LAYER.badges, n = 1) => ({
    id,
    layer,
    order,
    dx,
    dy: 0,
    ...drawnSize(layer, { tier, n }),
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

  it("puts a ring above letters, and a closure above everything", () => {
    const ring = at("ring", "", 0, 12, LAYER.rings, 30);
    const closed = at("x", "D", 0, 10, LAYER.closures);
    expect(pickTarget([at("d", "D", 5, 1), ring])?.id).toBe("ring");
    expect(pickTarget([at("d", "D", 5, 1), ring, closed])?.id).toBe("x");
  });

  it("knows a closure's own sign is wider than the dot it is further out", () => {
    expect(drawnSize(LAYER.badges, { closed: 1 }).width).toBeLessThan(drawnSize(LAYER.closures, {}).width);
  });

  it("takes the nearest when the tap lands beside them all", () => {
    expect(pickTarget([at("d", "D", 5, 19), at("a", "A", 2, 16)])?.id).toBe("a");
    expect(pickTarget([])).toBeNull();
  });
});
