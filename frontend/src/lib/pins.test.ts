import pinsSample from "@samples/pins.json";
import feedsSample from "@samples/feeds.json";
import { decodePins, pinsFromPlaces } from "./pins";
import { permitsOf } from "./stores";
import type { FeedsEnvelope, Pins } from "./types";

const sample = pinsSample as unknown as Pins;

describe("decodePins", () => {
  it("turns rows into objects by field name", () => {
    const pins = decodePins(sample);
    expect(pins).toHaveLength(sample.count);
    expect(pins[0]).toEqual({
      id: "k224smc7",
      lat: 47.58389,
      lng: -122.38635,
      tier: "A",
      nativeRank: 1,
      nativeLabel: null,
      type: "restaurant",
      county: "us-wa-king",
      recentlyClosed: false,
    });
  });

  it("marks recent closures", () => {
    const closed = decodePins(sample).filter((p) => p.recentlyClosed);
    expect(closed.length).toBe(9);
  });

  it("follows the field order the API sends, not a fixed one", () => {
    const pins = decodePins({
      ...sample,
      fields: ["native_label", "type", "flags", "native_rank", "tier", "lng", "lat", "id"],
      rows: [["BEST", "bakery", 1, 0, "NEW", -122.3, 47.6, "kabc"]],
      count: 1,
    });
    expect(pins).toEqual([
      {
        id: "kabc",
        lat: 47.6,
        lng: -122.3,
        tier: "NEW",
        nativeRank: 0,
        nativeLabel: "BEST",
        type: "bakery",
        county: null,
        recentlyClosed: true,
      },
    ]);
  });

  it("leaves out permanently closed places", () => {
    const pins = decodePins({
      ...sample,
      rows: [
        ["kgone", 47.6, -122.3, "A", 1, 2, "restaurant"],
        ["khere", 47.6, -122.3, "A", 1, 0, "restaurant"],
      ],
      count: 2,
    });
    expect(pins.map((p) => p.id)).toEqual(["khere"]);
  });
});

describe("pinsFromPlaces", () => {
  const { recent_closures: closures, recently_inspected: inspected } = (feedsSample as unknown as FeedsEnvelope).data;

  it("makes a pin for each place that has a spot on the map", () => {
    const pins = pinsFromPlaces(inspected);
    expect(pins).toHaveLength(inspected.filter((p) => p.location).flatMap(permitsOf).length);
    const first = inspected.find((p) => p.location)!;
    expect(pins[0]).toEqual({
      id: first.id,
      lat: first.location!.lat,
      lng: first.location!.lng,
      tier: first.klybite.tier,
      nativeRank: first.native.rank,
      nativeLabel: null,
      type: first.type,
      county: "us-wa-king",
      recentlyClosed: false,
    });
  });

  it("marks places from the closures feed as recently closed", () => {
    expect(pinsFromPlaces(closures).every((p) => p.recentlyClosed)).toBe(true);
  });

  it("gives each counter of a store its own pin, in its own letter", () => {
    const store = inspected.find((p) => p.location && p.counters.length > 1)!;
    const pins = pinsFromPlaces([store]);
    expect(pins.map((p) => [p.id, p.tier])).toEqual(store.counters.map((c) => [c.id, c.klybite.tier]));
    expect(new Set(pins.map((p) => `${p.lat},${p.lng}`)).size).toBe(1);
  });

  it("gives a place in two lists one pin, and keeps its closure", () => {
    const shut = closures.find((p) => p.location)!;
    const pins = pinsFromPlaces([{ ...shut, closed_on: null }, shut]);
    expect(pins).toHaveLength(1);
    expect(pins[0]!.recentlyClosed).toBe(true);
  });
});
