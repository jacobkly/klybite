import closureInspections from "@samples/place-recent-closure-inspections.json";
import closurePlace from "@samples/place-recent-closure.json";
import newPlace from "@samples/place-tier-new.json";
import tierA from "@samples/place-tier-a.json";
import search from "@samples/search.json";
import { closureDate, placeDescription, ratingFromPlace, ratingFromSummary, tierSpans } from "./place";
import type { InspectionPage, PlaceEnvelope, SearchEnvelope } from "./types";

const a = (tierA as PlaceEnvelope).data;

describe("placeDescription", () => {
  it("sums up the rating in a sentence or three", () => {
    expect(placeDescription(ratingFromPlace(a))).toBe(
      "Klybite A. Officially Excellent. Last inspected Nov 18, 2026.",
    );
    expect(placeDescription(ratingFromPlace((newPlace as PlaceEnvelope).data))).toBe(
      "Not enough recent inspections for a Klybite rating yet. Officially Good. Last inspected Feb 10, 2026.",
    );
  });

  it("leads with a recent closure", () => {
    expect(placeDescription(ratingFromPlace((closurePlace as PlaceEnvelope).data))).toMatch(
      /^Closed by the health department recently\. Klybite D\./,
    );
  });
});

describe("tierSpans", () => {
  it("folds the history into runs of the same tier, newest first", () => {
    expect(
      tierSpans([
        { as_of: "2024-02-12", tier: "B", metric: 12 },
        { as_of: "2024-06-03", tier: "B", metric: 11 },
        { as_of: "2025-07-21", tier: "A", metric: 0 },
        { as_of: "2026-11-19", tier: "A", metric: 5 },
      ]),
    ).toEqual([
      { tier: "A", from: "2025-07-21", to: null },
      { tier: "B", from: "2024-02-12", to: "2025-07-21" },
    ]);
  });

  it("handles an empty or missing history", () => {
    expect(tierSpans([])).toEqual([]);
    expect(tierSpans(undefined)).toEqual([]);
  });
});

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
      unlisted: false,
      county: "King County",
      officialUrl: a.links.official,
    });
  });

  it("marks a place the county dropped, and the preview text says so first", () => {
    const r = ratingFromPlace({ ...a, status: "unknown" });
    expect(r.unlisted).toBe(true);
    expect(placeDescription(r)).toMatch(/^King County no longer lists this place\. Klybite A\./);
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
    expect(closureDate((closureInspections as InspectionPage).data)).toBe("2026-12-02");
  });

  it("is null when nothing closed it", () => {
    expect(closureDate([])).toBeNull();
  });
});
