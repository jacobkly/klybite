import pinsSample from "@samples/pins.json";
import searchSample from "@samples/search.json";
import {
  type Facts,
  type Filters,
  MAP_DIMS,
  NO_FILTERS,
  RESULT_DIMS,
  activeCount,
  applyFilters,
  countiesPicked,
  countOptions,
  factsFromPin,
  factsFromSummary,
  mapParams,
  matches,
  officialKey,
  optionsIn,
  parseFilters,
  setWithin,
  toggle,
  writeFilters,
} from "./filters";
import { decodePins } from "./pins";
import type { Pins, PlaceSummary } from "./types";

const pins = decodePins(pinsSample as unknown as Pins);
const results = searchSample.data as PlaceSummary[];
const NOW = new Date("2026-11-25T12:00:00Z");

function fact(over: Partial<Facts>): Facts {
  return { tier: "A", official: 1, type: "restaurant", ...over };
}

describe("parseFilters", () => {
  it("reads repeated params from a URL", () => {
    const f = parseFilters(new URLSearchParams("tier=A&tier=B&type=bakery&official=1&official=none&closed=1"), MAP_DIMS);
    expect(f).toEqual({ tier: ["A", "B"], official: ["1", "none"], type: ["bakery"], county: [], closed: true, within: null });
  });

  it("reads Next's searchParams objects too", () => {
    const f = parseFilters({ tier: ["C", "D"], type: "restaurant", p: "k7gvt5uz" }, MAP_DIMS);
    expect(f.tier).toEqual(["C", "D"]);
    expect(f.type).toEqual(["restaurant"]);
  });

  it("drops values it doesn't know and repeats", () => {
    const f = parseFilters(new URLSearchParams("tier=Z&tier=a&tier=A&tier=A&official=0&official=x&type=Bad%20Type&closed=yes"), MAP_DIMS);
    expect(f).toEqual({ ...NO_FILTERS, tier: ["A"] });
  });

  it("keeps place types it hasn't seen, as long as they look like one", () => {
    expect(parseFilters(new URLSearchParams("type=night_market"), MAP_DIMS).type).toEqual(["night_market"]);
  });

  it("reads counties, and only values that look like one", () => {
    const f = parseFilters(new URLSearchParams("county=us-wa-snohomish&county=King&county=us-wa-king"), MAP_DIMS);
    expect(f.county).toEqual(["us-wa-king", "us-wa-snohomish"]);
  });

  it("leaves out what a screen can't filter on", () => {
    const params = new URLSearchParams("closed=1&within=6m&tier=A");
    expect(parseFilters(params, MAP_DIMS)).toEqual({ ...NO_FILTERS, tier: ["A"], closed: true });
    expect(parseFilters(params, RESULT_DIMS)).toEqual({ ...NO_FILTERS, tier: ["A"], closed: true, within: "6m" });
  });
});

describe("mapParams", () => {
  it("reads the place, the map filters and the open sheet from a URL", () => {
    const params = new URLSearchParams(
      "p=k7gvt5uz&tier=A&type=bakery&within=6m&filters=open&q=%20pho%20%20king%20&view=map",
    );
    expect(mapParams(params)).toEqual({
      initialId: "k7gvt5uz",
      initialFilters: { ...NO_FILTERS, tier: ["A"], type: ["bakery"], within: "6m" },
      openFilters: true,
      initialQuery: "pho king",
      mapOnly: true,
      startList: false,
    });
  });

  it("reads the same from the server's params object", () => {
    expect(mapParams({ p: ["one", "two"], closed: "1" })).toEqual({
      initialId: null,
      initialFilters: { ...NO_FILTERS, closed: true },
      openFilters: false,
      initialQuery: "",
      mapOnly: false,
      startList: false,
    });
  });

  it("opens on the list, and leaves out filters pins can't answer when there's no search", () => {
    expect(mapParams(new URLSearchParams("view=list&within=6m"))).toMatchObject({
      initialFilters: NO_FILTERS,
      startList: true,
    });
  });

  it("starts empty with nothing in the URL", () => {
    expect(mapParams(new URLSearchParams())).toEqual({
      initialId: null,
      initialFilters: NO_FILTERS,
      openFilters: false,
      initialQuery: "",
      mapOnly: false,
      startList: false,
    });
  });
});

describe("writeFilters", () => {
  it("replaces the filter params and keeps the rest", () => {
    const params = new URLSearchParams("p=k7gvt5uz&tier=D&filters=open");
    const out = writeFilters(params, { ...NO_FILTERS, tier: ["A", "B"], type: ["bakery"] });
    expect(out.toString()).toBe("p=k7gvt5uz&filters=open&tier=A&tier=B&type=bakery");
    expect(params.toString()).toBe("p=k7gvt5uz&tier=D&filters=open");
  });

  it("writes nothing when nothing is set", () => {
    expect(writeFilters(new URLSearchParams(), NO_FILTERS).toString()).toBe("");
  });

  it("round-trips through parse", () => {
    const f = { tier: ["NEW" as const], official: ["none"], type: ["grocery", "market"], county: ["us-wa-king"], closed: false, within: "12m" as const };
    expect(parseFilters(writeFilters(new URLSearchParams(), f), RESULT_DIMS)).toEqual(f);
  });
});

describe("toggle and counts", () => {
  it("adds a value, then takes it away", () => {
    const on = toggle(NO_FILTERS, "tier", "C");
    expect(on.tier).toEqual(["C"]);
    expect(toggle(on, "tier", "C").tier).toEqual([]);
    expect(NO_FILTERS.tier).toEqual([]);
  });

  it("keeps a stable order however they were picked", () => {
    expect(toggle(toggle(NO_FILTERS, "tier", "D"), "tier", "A").tier).toEqual(["A", "D"]);
  });

  it("sets and clears the inspected-within choice", () => {
    expect(setWithin(NO_FILTERS, "6m").within).toBe("6m");
    expect(setWithin(setWithin(NO_FILTERS, "6m"), null).within).toBeNull();
  });

  it("counts each value as one active filter", () => {
    expect(activeCount(NO_FILTERS)).toBe(0);
    expect(activeCount({ ...NO_FILTERS, tier: ["A", "B"], closed: true, within: "6m" })).toBe(4);
  });
});

describe("matches", () => {
  it("matches everything with no filters", () => {
    expect(matches(fact({}), NO_FILTERS, NOW)).toBe(true);
  });

  it("is any of the values within a group and all of the groups together", () => {
    const f = { ...NO_FILTERS, tier: ["A" as const, "B" as const], type: ["bakery"] };
    expect(matches(fact({ tier: "B", type: "bakery" }), f, NOW)).toBe(true);
    expect(matches(fact({ tier: "C", type: "bakery" }), f, NOW)).toBe(false);
    expect(matches(fact({ tier: "A", type: "restaurant" }), f, NOW)).toBe(false);
  });

  it("keeps a label without a rank to its own county", () => {
    const best = fact({ official: 0, officialLabel: "NEEDS IMPROVEMENT", county: "us-wa-kitsap" });
    const f = { ...NO_FILTERS, official: ["us-wa-kitsap.needs-improvement"] };
    expect(matches(best, f, NOW)).toBe(true);
    expect(matches({ ...best, county: "us-wa-pierce" }, f, NOW)).toBe(false);
    expect(matches(best, { ...NO_FILTERS, official: ["none"] }, NOW)).toBe(false);
    const from = parseFilters(new URLSearchParams("official=none&official=us-wa-kitsap.best&official=4&official=.x"), MAP_DIMS);
    expect(from.official).toEqual(["4", "us-wa-kitsap.best", "none"]);
  });

  it("counts King County's not rated labels as no official rating", () => {
    expect(officialKey(null, "Not Rated", "us-wa-king")).toBe("none");
    expect(officialKey(null, "Rating Not Available", "us-wa-king")).toBe("none");
    expect(officialKey(null, "NEEDS IMPROVEMENT", "us-wa-kitsap")).toBe("us-wa-kitsap.needs-improvement");
  });

  it("knows which counties a filter is about", () => {
    const picked = (over: Partial<Filters>) => countiesPicked({ ...NO_FILTERS, ...over });
    expect(picked({ county: ["us-wa-king"], official: ["us-wa-kitsap.best"] })).toEqual(["us-wa-king"]);
    expect(picked({ official: ["us-wa-kitsap.best", "us-wa-kitsap.new"] })).toEqual(["us-wa-kitsap"]);
    // Other counties can match these too
    expect(picked({ official: ["1", "us-wa-kitsap.best"] })).toEqual([]);
    expect(picked({ official: ["none"] })).toEqual([]);
    expect(picked({})).toEqual([]);
  });

  it("matches no official rating with none", () => {
    const f = { ...NO_FILTERS, official: ["none"] };
    expect(matches(fact({ official: null }), f, NOW)).toBe(true);
    expect(matches(fact({ official: 2 }), f, NOW)).toBe(false);
  });

  it("only keeps recent closures when asked", () => {
    const f = { ...NO_FILTERS, closed: true };
    expect(matches(fact({ closed: true }), f, NOW)).toBe(true);
    expect(matches(fact({ closed: false }), f, NOW)).toBe(false);
  });

  it("checks the last inspection date against 6 or 12 months back", () => {
    const six = { ...NO_FILTERS, within: "6m" as const };
    const twelve = { ...NO_FILTERS, within: "12m" as const };
    expect(matches(fact({ inspected: "2026-05-25" }), six, NOW)).toBe(true);
    expect(matches(fact({ inspected: "2026-05-24" }), six, NOW)).toBe(false);
    expect(matches(fact({ inspected: "2026-05-24" }), twelve, NOW)).toBe(true);
    expect(matches(fact({ inspected: null }), twelve, NOW)).toBe(false);
  });
});

describe("countOptions", () => {
  const items: Facts[] = [
    fact({ tier: "A", type: "restaurant", official: 1 }),
    fact({ tier: "A", type: "bakery", official: 1 }),
    fact({ tier: "B", type: "restaurant", official: 2 }),
    fact({ tier: "D", type: "restaurant", official: 4, closed: true }),
    fact({ tier: "NEW", type: "grocery", official: null }),
  ];

  it("counts every option with nothing picked", () => {
    const c = countOptions(items, NO_FILTERS, NOW);
    expect(c.total).toBe(5);
    expect(c.tier).toEqual({ A: 2, B: 1, D: 1, NEW: 1 });
    expect(c.type).toEqual({ restaurant: 3, bakery: 1, grocery: 1 });
    expect(c.official).toEqual({ "1": 2, "2": 1, "4": 1, none: 1 });
    expect(c.closed).toBe(1);
  });

  it("narrows the other groups but not the group being picked from", () => {
    const c = countOptions(items, { ...NO_FILTERS, tier: ["A"] }, NOW);
    expect(c.total).toBe(2);
    // Picking A shouldn't hide B, or nobody could add it
    expect(c.tier).toEqual({ A: 2, B: 1, D: 1, NEW: 1 });
    expect(c.type).toEqual({ restaurant: 1, bakery: 1 });
    expect(c.closed).toBe(0);
  });

  it("counts what adding an option would show", () => {
    const c = countOptions(items, { ...NO_FILTERS, type: ["restaurant"] }, NOW);
    expect(c.tier).toEqual({ A: 1, B: 1, D: 1 });
    expect(c.total).toBe(3);
  });

  it("counts inspected within for places that have a date", () => {
    const dated = [fact({ inspected: "2026-10-01" }), fact({ inspected: "2026-02-01" }), fact({ inspected: "2024-01-01" })];
    expect(countOptions(dated, NO_FILTERS, NOW).within).toEqual({ "6m": 1, "12m": 2 });
  });
});

describe("a store with several counters", () => {
  const deli = fact({ tier: "B", official: 2, type: "deli" });
  const bakery = fact({ tier: "A", official: 1, type: "bakery" });
  const store = [deli, bakery, fact({ tier: "A", official: 1, type: "grocery" })];

  it("stays when any one counter passes every filter", () => {
    const keep = (f: Partial<typeof NO_FILTERS>) => applyFilters([store], (x) => x, { ...NO_FILTERS, ...f }, NOW).length;
    expect(keep({ tier: ["B"] })).toBe(1);
    expect(keep({ tier: ["B"], type: ["deli"] })).toBe(1);
    // The deli has the B and the bakery has the A, so no one counter is both
    expect(keep({ tier: ["B"], type: ["bakery"] })).toBe(0);
    expect(keep({ tier: ["D"] })).toBe(0);
  });

  it("counts once for each option, however many counters have it", () => {
    const c = countOptions([store], NO_FILTERS, NOW);
    expect(c.total).toBe(1);
    expect(c.tier).toEqual({ A: 1, B: 1 });
    expect(c.type).toEqual({ deli: 1, bakery: 1, grocery: 1 });
  });

  it("counts what you'd see after adding an option", () => {
    const picked = { ...NO_FILTERS, tier: ["B" as const] };
    const c = countOptions([store, bakery], picked, NOW);
    expect(c.total).toBe(1);
    for (const type of ["deli", "bakery", "grocery"]) {
      expect(c.type[type] ?? 0).toBe(applyFilters([store, bakery], (x) => x, { ...picked, type: [type] }, NOW).length);
    }
  });

  it("offers every option its counters have", () => {
    expect(optionsIn([store]).tier).toEqual(["A", "B"]);
    expect(optionsIn([store]).official).toEqual(["1", "2"]);
  });
});

describe("with the sample data", () => {
  it("counts every pin on the map once by tier", () => {
    const facts = pins.map(factsFromPin);
    const c = countOptions(facts, NO_FILTERS, NOW);
    expect(c.total).toBe(pins.length);
    expect(Object.values(c.tier).reduce((a, b) => a + b, 0)).toBe(pins.length);
  });

  it("filters and counts by county", () => {
    const facts = pins.map(factsFromPin);
    expect(optionsIn(facts).county).toEqual(["us-wa-king", "us-wa-snohomish"]);
    const f = { ...NO_FILTERS, county: ["us-wa-snohomish"] };
    const shown = applyFilters(pins, factsFromPin, f);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((p) => p.county === "us-wa-snohomish")).toBe(true);
    const c = countOptions(facts, f, NOW);
    expect(c.total).toBe(shown.length);
    // The other county's count stays, so you can see what adding it would show
    expect(c.county["us-wa-king"]).toBe(pins.length - shown.length);
  });

  it("finds no food trucks on the map, since they have no pins", () => {
    expect(optionsIn(pins.map(factsFromPin)).type).not.toContain("food_truck");
  });

  it("lists the options in a fixed order", () => {
    const present = optionsIn(pins.map(factsFromPin));
    expect(present.tier.slice(0, 4)).toEqual(["A", "B", "C", "D"]);
    expect(present.type[0]).toBe("restaurant");
    expect(present.official.at(-1)).toBe("none");
  });

  it("reads search results the same way", () => {
    const facts = factsFromSummary(results[1]);
    expect(facts).toEqual({ tier: "B", official: 2, officialLabel: "Good", type: "restaurant", county: "us-wa-king", inspected: "2026-09-16" });
    const c = countOptions(results.map(factsFromSummary), { ...NO_FILTERS, tier: ["B"] }, NOW);
    expect(c.total).toBe(results.filter((r) => r.klybite.tier === "B").length);
  });
});
