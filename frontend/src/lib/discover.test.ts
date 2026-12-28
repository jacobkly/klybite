import { createApi } from "./api";
import { inspectedLately, listCities, loadDiscover, outOf100, pickChains, toStory } from "./discover";
import { sampleTransport } from "./samples-fs";
import type { AreaEnvelope, BoundaryCollection, ChainSummary, Facets } from "./types";

const api = createApi(sampleTransport);

const chain = (id: string, locations: number, rated: number) =>
  ({ id, name: id, locations, rated_locations: rated, tier_counts: { A: rated } }) as unknown as ChainSummary;

const outline = (...cities: [key: string, places: number][]) =>
  ({
    features: cities.map(([key, places]) => ({
      properties: { key, name: key, places, rated: places, tier_counts: { A: places } },
    })),
  }) as unknown as Pick<BoundaryCollection, "features">;

const facet = (n?: number) => ({ inspected_within: n === undefined ? {} : { "6m": n } }) as unknown as Facets;

const county = (tier_counts: Record<string, number>) =>
  ({
    name: "King County",
    key: "king",
    tier_counts,
    routine_inspections_24m: 200,
    common_violations: [],
  }) as unknown as AreaEnvelope["data"];

describe("loadDiscover", () => {
  it("brings the feeds, the chains and the cities together", async () => {
    const bundle = await loadDiscover(api);
    expect(bundle.feeds.recent_closures.length).toBeGreaterThan(0);
    expect(bundle.chains?.county).toBe("King County");
    expect(bundle.chains?.list.length).toBeGreaterThan(0);
    expect(bundle.cities[0]?.key).toBe("seattle");
    // Only King County's facets are sampled, and half a total is worse than none
    expect(bundle.inspected).toBeNull();
  });

  it("keeps the feeds when every extra part fails", async () => {
    const no = async () => {
      throw new Error("down");
    };
    const bundle = await loadDiscover({ feeds: api.feeds, jurisdictions: no, chains: no, boundaries: no, facets: no, area: no });
    expect(bundle.feeds.recent_closures.length).toBeGreaterThan(0);
    expect(bundle).toMatchObject({ story: null, chains: null, cities: [], inspected: null });
  });

  it("tells the story of the county with the most places", async () => {
    const asked: string[] = [];
    const area = async (kind: string, key: string) => {
      asked.push(`${kind}/${key}`);
      return { data: county({ A: 80, B: 20 }) } as AreaEnvelope;
    };
    const { story } = await loadDiscover({ ...api, area });
    expect(asked).toEqual(["county/king"]);
    expect(story).toMatchObject({ county: "King County", key: "king", rated: 100 });
  });

  it("doesn't wait long for a slow part", async () => {
    const slow = { ...api, chains: () => new Promise<never>(() => {}) };
    expect((await loadDiscover(slow, new Date(), 200)).chains).toBeNull();
  });
});

describe("pickChains", () => {
  it("leaves out a chain when most of its locations have no rating", () => {
    const picked = pickChains([chain("kiosks", 100, 49), chain("shops", 90, 45), chain("none", 10, 0)]);
    expect(picked.map((c) => c.id)).toEqual(["shops"]);
  });

  it("stops at eight", () => {
    expect(pickChains(Array.from({ length: 12 }, (_, i) => chain(`c${i}`, 10, 10)))).toHaveLength(8);
  });
});

describe("listCities", () => {
  it("puts the city with the most places first and skips empty ones", () => {
    expect(listCities([outline(["kent", 5], ["beaux-arts", 0], ["seattle", 9])]).map((c) => c.key)).toEqual([
      "seattle",
      "kent",
    ]);
  });

  it("lists a city in two counties once, with the fuller count", () => {
    const cities = listCities([outline(["bothell", 40]), outline(["bothell", 70])]);
    expect(cities).toEqual([expect.objectContaining({ key: "bothell", places: 70 })]);
  });
});

describe("inspectedLately", () => {
  it("adds the counties up", () => {
    expect(inspectedLately([facet(10), facet(5)])).toBe(15);
  });

  it("says nothing when a county's number is missing", () => {
    expect(inspectedLately([facet(10), null])).toBeNull();
    expect(inspectedLately([facet(10), facet()])).toBeNull();
    expect(inspectedLately([])).toBeNull();
  });
});

describe("outOf100", () => {
  it("rounds to whole places that add up to 100", () => {
    expect(outOf100([7837, 1793, 755, 162])).toEqual([74, 17, 7, 2]);
    expect(outOf100([1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("has nothing to share out when there are no places", () => {
    expect(outOf100([0, 0])).toEqual([0, 0]);
  });
});

describe("toStory", () => {
  it("counts only places with a letter", () => {
    const story = toStory(county({ A: 150, B: 30, C: 15, D: 5, NEW: 400 }));
    expect(story?.rated).toBe(200);
    expect(story?.letters.map((l) => l.of100)).toEqual([75, 15, 8, 2]);
  });

  it("stays quiet when too few places are rated", () => {
    expect(toStory(county({ A: 99 }))).toBeNull();
  });
});
