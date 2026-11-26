import pinsSample from "@samples/pins.json";
import { decodePins } from "./pins";
import type { Pins } from "./types";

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
      type: "restaurant",
      recentlyClosed: false,
    });
  });

  it("marks recent closures", () => {
    const closed = decodePins(sample).filter((p) => p.recentlyClosed);
    expect(closed.length).toBe(11);
  });

  it("follows the field order the API sends, not a fixed one", () => {
    const pins = decodePins({
      ...sample,
      fields: ["type", "flags", "native_rank", "tier", "lng", "lat", "id"],
      rows: [["bakery", 1, null, "NEW", -122.3, 47.6, "kabc"]],
      count: 1,
    });
    expect(pins).toEqual([
      {
        id: "kabc",
        lat: 47.6,
        lng: -122.3,
        tier: "NEW",
        nativeRank: null,
        type: "bakery",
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
