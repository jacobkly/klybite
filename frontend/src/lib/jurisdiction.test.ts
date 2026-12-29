import jurisdictionsSample from "@samples/jurisdictions.json";
import {
  countyNames,
  lastUpdated,
  loadAbout,
  loadCounties,
  loadedCounties,
  officialLabels,
  staleCounties,
} from "./jurisdiction";
import type { Jurisdiction, JurisdictionList } from "./types";

const list = jurisdictionsSample as unknown as JurisdictionList;
const counties = loadedCounties(list);
const [king, snohomish] = counties as [Jurisdiction, Jurisdiction];
const down = { jurisdictions: () => Promise.reject(new Error("down")) };

const behind = (j: Jurisdiction): Jurisdiction => ({ ...j, sources: j.sources.map((s) => ({ ...s, stale: true })) });

describe("jurisdiction", () => {
  it("leaves out a county that has no places yet", () => {
    expect(countyNames(counties)).toEqual(["King County", "Snohomish County"]);
    const empty = { ...list, data: [king, { ...snohomish, places: 0 }] };
    expect(countyNames(loadedCounties(empty))).toEqual(["King County"]);
  });

  it("lists the ranked official labels as published", () => {
    const labels = { "1": "Excellent", "2": "Good", "3": "Okay", "4": "Needs To Improve" };
    expect(officialLabels(counties)).toEqual(labels);
    // Snohomish County doesn't publish a rating of its own.
    expect(officialLabels([snohomish])).toEqual({});
    expect(officialLabels([])).toEqual({});
  });

  it("dates a county by its newest source, and several by the one furthest behind", () => {
    expect(lastUpdated([king])).toBe("2026-12-28T15:17:32Z");
    expect(lastUpdated([snohomish])).toBe("2026-12-24T08:00:00Z");
    expect(lastUpdated([king, snohomish])).toBe("2026-12-24T08:00:00Z");
    expect(lastUpdated([])).toBeNull();
  });

  it("names the counties that are behind", () => {
    expect(staleCounties(counties)).toEqual([]);
    expect(staleCounties([king, behind(snohomish)])).toEqual(["Snohomish County"]);
    expect(staleCounties([])).toEqual([]);
  });

  it("loads quietly, so a screen still renders when the API is down", async () => {
    expect(countyNames(await loadCounties({ jurisdictions: async () => list }))).toEqual(countyNames(counties));
    expect(await loadCounties(down)).toEqual([]);
  });

  it("loads the About page data with the method version", async () => {
    const about = await loadAbout({ jurisdictions: async () => list });
    expect(about.counties).toEqual(counties);
    expect(about.methodVersion).toBe("kly-wa-v2");
    expect(await loadAbout(down)).toEqual({ counties: [], methodVersion: null });
  });
});
