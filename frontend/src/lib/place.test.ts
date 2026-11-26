import closureInspections from "@samples/place-recent-closure-inspections.json";
import closurePlace from "@samples/place-recent-closure.json";
import newPlace from "@samples/place-tier-new.json";
import tierA from "@samples/place-tier-a.json";
import search from "@samples/search.json";
import { closureDate, ratingFromPlace, ratingFromSummary } from "./place";
import type { InspectionPage, PlaceEnvelope, SearchEnvelope } from "./types";

const a = (tierA as PlaceEnvelope).data;

describe("ratingFromPlace", () => {
  it("collects what the rating components need", () => {
    expect(ratingFromPlace(a)).toEqual({
      tier: "A",
      percentile: 46,
      nativeLabel: "Excellent",
      nativeRank: 1,
      lastInspection: "2026-11-18",
      firstInspection: "2006-02-01",
      metric: 2.5,
      inspectionsUsed: 2,
      trend: "steady",
      overrideReason: null,
      recentlyClosed: false,
      officialUrl: a.links.official,
    });
  });

  it("marks a recent closure from the override", () => {
    expect(ratingFromPlace((closurePlace as PlaceEnvelope).data).recentlyClosed).toBe(true);
  });

  it("has no metric or trend for NEW", () => {
    const r = ratingFromPlace((newPlace as PlaceEnvelope).data);
    expect(r.tier).toBe("NEW");
    expect(r.percentile).toBeNull();
    expect(r.trend).toBe("not_enough_data");
  });
});

describe("ratingFromSummary", () => {
  it("works from a list row", () => {
    const row = (search as SearchEnvelope).data[0]!;
    expect(ratingFromSummary(row)).toMatchObject({
      tier: "NEW",
      nativeLabel: "Okay",
      nativeRank: 3,
      lastInspection: "2026-04-24",
      recentlyClosed: false,
    });
  });

  it("treats closed_on as a recent closure", () => {
    const row = { ...(search as SearchEnvelope).data[0]!, closed_on: "2026-11-23" };
    expect(ratingFromSummary(row).recentlyClosed).toBe(true);
  });
});

describe("closureDate", () => {
  it("finds the newest inspection that closed the business", () => {
    expect(closureDate((closureInspections as InspectionPage).data)).toBe("2026-11-23");
  });

  it("is null when nothing closed it", () => {
    expect(closureDate([])).toBeNull();
  });
});
