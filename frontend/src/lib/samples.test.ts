import { resolveSample } from "./samples";

describe("resolveSample", () => {
  it("finds an exact url", () => {
    expect(resolveSample("/v1/places/k7gvt5uz")).toEqual({
      file: "place-tier-a.json",
      status: 200,
    });
  });

  it("matches the query string too", () => {
    expect(resolveSample("/v1/search?q=coffee&lat=47.6062&lng=-122.3321")?.file).toBe(
      "search-near-me.json",
    );
  });

  it("ignores extra query params the sample doesn't have", () => {
    expect(resolveSample("/v1/feeds?jurisdiction=us-wa-king&limit=5")?.file).toBe("feeds.json");
  });

  it("answers an unknown search with no results", () => {
    expect(resolveSample("/v1/search?q=burgers")).toEqual({
      file: "search-no-results.json",
      status: 200,
    });
  });

  it("keeps the 422 for a search with no query", () => {
    expect(resolveSample("/v1/search")).toEqual({ file: "error-invalid.json", status: 422 });
  });

  it("answers an unknown place with the 404 sample", () => {
    expect(resolveSample("/v1/places/zzzzzzzz")).toEqual({
      file: "error-not-found.json",
      status: 404,
    });
    expect(resolveSample("/v1/places/zzzzzzzz/inspections")?.status).toBe(404);
  });

  it("returns null when nothing fits", () => {
    expect(resolveSample("/v1/nothing-here")).toBeNull();
  });
});
