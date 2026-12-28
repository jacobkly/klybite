import { createApi } from "./api";
import { inspectedLately, listCities, loadDiscover, pickChains } from "./discover";
import { sampleTransport } from "./samples-fs";
import type { BoundaryCollection, ChainSummary, Facets } from "./types";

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
    const bundle = await loadDiscover({ feeds: api.feeds, jurisdictions: no, chains: no, boundaries: no, facets: no });
    expect(bundle.feeds.recent_closures.length).toBeGreaterThan(0);
    expect(bundle).toMatchObject({ chains: null, cities: [], inspected: null });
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
