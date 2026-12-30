import jurisdictionsSample from "@samples/jurisdictions.json";
import {
  countyNames,
  lastUpdated,
  loadAbout,
  loadCounties,
  loadedCounties,
  officialGroups,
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

  it("lists each county's official labels as published", () => {
    const kings = {
      county: "King County",
      options: [
        { key: "1", label: "Excellent" },
        { key: "2", label: "Good" },
        { key: "3", label: "Okay" },
        { key: "4", label: "Needs To Improve" },
      ],
    };
    // Snohomish County doesn't publish a rating of its own.
    expect(officialGroups(counties)).toEqual([kings]);
    expect(officialGroups([])).toEqual([]);

    const labels = [{ value: "NEEDS IMPROVEMENT", label: "Needs Improvement", rank: null }];
    const system = { ...king.rating_system!, labels };
    const kitsap: Jurisdiction = { ...king, slug: "us-wa-kitsap", short_name: "Kitsap County", rating_system: system };
    expect(officialGroups([king, kitsap])).toEqual([
      kings,
      { county: "Kitsap County", options: [{ key: "us-wa-kitsap.needs-improvement", label: "Needs Improvement" }] },
    ]);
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
    expect(about.methodVersion).toBe("kly-wa-v3");
    expect(await loadAbout(down)).toEqual({ counties: [], methodVersion: null });
  });
});
