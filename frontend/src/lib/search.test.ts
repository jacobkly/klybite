import searchSample from "@samples/search.json";
import { MAX_QUERY, cleanQuery, distanceMeters, rankResults, searchHref } from "./search";
import { NO_FILTERS } from "./filters";
import type { PlaceSummary } from "./types";

const results = searchSample.data as PlaceSummary[];
const SEATTLE = { lat: 47.6062, lng: -122.3321 };

describe("cleanQuery", () => {
  it("trims and squashes spaces", () => {
    expect(cleanQuery("  pho   bac  ")).toBe("pho bac");
  });

  it("is empty for nothing at all", () => {
    expect(cleanQuery(undefined)).toBe("");
    expect(cleanQuery(["   "])).toBe("");
  });

  it("takes the first value when the URL repeats q", () => {
    expect(cleanQuery(["pho", "tacos"])).toBe("pho");
  });

  it("stops at the API's limit", () => {
    expect(cleanQuery("a".repeat(150))).toHaveLength(MAX_QUERY);
  });
});

describe("distanceMeters", () => {
  it("is zero for the same spot", () => {
    expect(distanceMeters(SEATTLE, SEATTLE)).toBe(0);
  });

  it("matches a known distance, Seattle to Tacoma", () => {
    const tacoma = { lat: 47.2529, lng: -122.4443 };
    expect(distanceMeters(SEATTLE, tacoma) / 1000).toBeCloseTo(40.3, 0);
  });
});

describe("rankResults", () => {
  it("keeps the API's best-match order without a location", () => {
    const ranked = rankResults(results, null);
    expect(ranked.map((r) => r.id)).toEqual(results.map((r) => r.id));
    expect(ranked.every((r) => r.distance_m == null)).toBe(true);
  });

  it("puts the closest first when it knows where you are, worked out on the device", () => {
    const ranked = rankResults(results, SEATTLE);
    const known = ranked.filter((r) => r.distance_m != null).map((r) => r.distance_m!);
    expect(known.length).toBeGreaterThan(0);
    expect(known).toEqual([...known].sort((a, b) => a - b));
  });

  it("puts places with no map location last, in their original order", () => {
    const ranked = rankResults(results, SEATTLE);
    const missing = results.filter((r) => !r.location).map((r) => r.id);
    expect(ranked.slice(ranked.length - missing.length).map((r) => r.id)).toEqual(missing);
    expect(ranked.slice(ranked.length - missing.length).every((r) => r.distance_m == null)).toBe(true);
  });

  it("doesn't change the results it was given", () => {
    const before = JSON.stringify(results);
    rankResults(results, SEATTLE);
    expect(JSON.stringify(results)).toBe(before);
  });
});

describe("searchHref", () => {
  it("builds the search URL with filters", () => {
    expect(searchHref("pho bac", { ...NO_FILTERS, tier: ["A"] })).toBe("/search?q=pho+bac&tier=A");
  });

  it("leaves q out when there's no query", () => {
    expect(searchHref("", NO_FILTERS)).toBe("/search");
  });
});
