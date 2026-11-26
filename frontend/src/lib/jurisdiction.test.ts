import jurisdictionsSample from "@samples/jurisdictions.json";
import { findJurisdiction, isStale, lastUpdated, loadAbout, loadJurisdiction, officialLabels } from "./jurisdiction";
import type { JurisdictionList } from "./types";

const list = jurisdictionsSample as unknown as JurisdictionList;
const king = findJurisdiction(list, "us-wa-king");

describe("jurisdiction", () => {
  it("finds King County", () => {
    expect(king?.name).toBe("King County, Washington");
    expect(findJurisdiction(list, "us-xx-nowhere")).toBeNull();
  });

  it("lists the ranked official labels as published", () => {
    expect(officialLabels(king)).toEqual({ "1": "Excellent", "2": "Good", "3": "Okay", "4": "Needs To Improve" });
    expect(officialLabels(null)).toEqual({});
  });

  it("dates the data by its newest source", () => {
    expect(lastUpdated(king)).toBe("2026-11-25T15:16:32Z");
    expect(lastUpdated(null)).toBeNull();
  });

  it("is stale when any source is", () => {
    expect(isStale(king)).toBe(false);
    expect(isStale({ ...king!, sources: [{ ...king!.sources[0], stale: true }] })).toBe(true);
    expect(isStale(null)).toBe(false);
  });

  it("loads quietly, so a screen still renders when the API is down", async () => {
    expect((await loadJurisdiction({ jurisdictions: async () => list }, "us-wa-king"))?.slug).toBe("us-wa-king");
    expect(await loadJurisdiction({ jurisdictions: () => Promise.reject(new Error("down")) }, "us-wa-king")).toBeNull();
  });

  it("loads the About page data with the method version", async () => {
    const about = await loadAbout({ jurisdictions: async () => list }, "us-wa-king");
    expect(about.jurisdiction?.strictness.routine_inspections).toBe(30457);
    expect(about.methodVersion).toBe("kly-wa-v1");
    expect(await loadAbout({ jurisdictions: () => Promise.reject(new Error("down")) }, "us-wa-king")).toEqual({
      jurisdiction: null,
      methodVersion: null,
    });
  });
});
