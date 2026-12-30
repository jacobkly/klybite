import { describe, expect, it } from "vitest";
import pinsSample from "@samples/pins.json";
import { buildMapData, mixOf, stackKey } from "./map-data";
import { type Pin, decodePins } from "./pins";
import type { Pins } from "./types";

const pin = (id: string, over: Partial<Pin> = {}): Pin => ({
  id,
  lat: 47.6,
  lng: -122.3,
  tier: "A",
  nativeRank: 1,
  type: "restaurant",
  recentlyClosed: false,
  ...over,
});

describe("mixOf", () => {
  it("counts each letter, and puts both kinds of no letter together", () => {
    expect(mixOf([pin("a"), pin("b"), pin("c", { tier: "D" }), pin("d", { tier: "NEW" }), pin("e", { tier: "UNRATED" })])).toEqual(
      { A: 2, B: 0, C: 0, D: 1, NEW: 2 },
    );
  });
});

describe("buildMapData", () => {
  it("turns single pins into point features with the tier and a draw order", () => {
    const data = buildMapData([pin("a1", { lat: 47.61, lng: -122.31 }), pin("d1", { tier: "D" })]);
    expect(data.places.features).toHaveLength(2);
    const [a, d] = data.places.features;
    expect(a?.geometry.coordinates).toEqual([-122.31, 47.61]);
    expect(a?.properties).toMatchObject({ pid: "a1", tier: "A", n: 1 });
    expect(d?.properties).toMatchObject({ pid: "d1", tier: "D", n: 1 });
    // Worse tiers draw on top of better ones.
    expect(d!.properties.order).toBeGreaterThan(a!.properties.order);
  });

  it("draws NEW and UNRATED under A", () => {
    const data = buildMapData([
      pin("a", { lat: 1 }),
      pin("n", { lat: 2, tier: "NEW" }),
      pin("u", { lat: 3, tier: "UNRATED" }),
    ]);
    const order = Object.fromEntries(data.places.features.map((f) => [f.properties.pid, f.properties.order]));
    expect(order.n).toBeLessThan(order.a!);
    expect(order.u).toBeLessThan(order.a!);
  });

  it("counts recent closures with the other places, and lists them again for their own signs", () => {
    const data = buildMapData([pin("open", { lat: 1 }), pin("shut", { lat: 2, tier: "D", recentlyClosed: true })]);
    const [open, shut] = data.places.features;
    expect(open?.properties).toMatchObject({ pid: "open", closed: 0 });
    expect(shut?.properties).toMatchObject({ pid: "shut", closed: 1 });
    // Over every letter
    const d = buildMapData([pin("d", { tier: "D" })]).places.features[0]!;
    expect(shut!.properties.order).toBeGreaterThan(d.properties.order);
    expect(data.closures.features).toHaveLength(1);
    expect(data.closures.features[0]?.properties).toMatchObject({ pid: "shut", tier: "D", closed: true });
  });

  it("folds places at the same spot into one stack with a count", () => {
    const data = buildMapData([
      pin("s1", { lat: 47.59521, lng: -122.33163 }),
      pin("s2", { lat: 47.59521, lng: -122.33163, tier: "C" }),
      pin("s3", { lat: 47.59521, lng: -122.33163 }),
      pin("solo", { lat: 47.7, lng: -122.4 }),
    ]);
    expect(data.places.features).toHaveLength(2);
    const stack = data.places.features.find((f) => f.properties.stack);
    expect(stack?.properties).toMatchObject({ n: 3, stack: stackKey(47.59521, -122.33163) });
    // The ring shows the mix inside, so a stack carries it
    expect(stack?.properties).toMatchObject({ A: 2, B: 0, C: 1, D: 0, NEW: 0 });
    expect(stack?.properties.pid).toBeUndefined();
    expect(data.stacks.get(stackKey(47.59521, -122.33163))?.map((p) => p.id)).toEqual(["s1", "s2", "s3"]);
  });

  it("keeps a closed place in its stack, and on top of it", () => {
    const data = buildMapData([
      pin("s1"),
      pin("s2"),
      pin("shut", { recentlyClosed: true }),
    ]);
    expect(data.stacks.get(stackKey(47.6, -122.3))?.map((p) => p.id)).toEqual(["s1", "s2", "shut"]);
    expect(data.places.features[0]?.properties).toMatchObject({ n: 3, closed: 1 });
    expect(data.closures.features.map((f) => f.properties.pid)).toEqual(["shut"]);
  });

  it("looks pins up by id", () => {
    const data = buildMapData([pin("a1"), pin("b1", { lat: 2 })]);
    expect(data.byId.get("b1")?.lat).toBe(2);
    expect(data.byId.has("nope")).toBe(false);
  });

  it("handles the whole King County snapshot", () => {
    const pins = decodePins(pinsSample as unknown as Pins);
    const data = buildMapData(pins);
    const singles = data.places.features.filter((f) => !f.properties.stack).length;
    const stacked = [...data.stacks.values()].reduce((sum, s) => sum + s.length, 0);
    expect(singles + stacked).toBe(pins.length);
    // Lumen Field and the food courts make some big stacks.
    const biggest = Math.max(...[...data.stacks.values()].map((s) => s.length));
    expect(biggest).toBeGreaterThan(20);
    expect(data.closures.features.length).toBeGreaterThan(0);
  });
});
