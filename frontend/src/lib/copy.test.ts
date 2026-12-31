import * as copy from "./copy";
import * as legal from "./legal";

const NOW = new Date("2026-11-25T12:00:00Z");
const KING = "King County";

describe("copy", () => {
  it("writes the official line in the county's own words", () => {
    expect(copy.officialLine("Good", 2, KING)).toBe("Officially Good · King County");
    expect(copy.officialLine("Needs To Improve", 4, KING)).toBe(
      "Officially Needs To Improve · King County",
    );
    expect(copy.officialLine("Rating Not Available", null, KING)).toBe(
      "Official rating: Rating Not Available · King County",
    );
    expect(copy.officialLine(null, null, KING)).toBeNull();
  });

  it("never rounds a share up to all or down to none", () => {
    expect(copy.chainShare(88, 100)).toBe("88% have an A");
    expect(copy.chainShare(299, 300)).toBe("Over 99% have an A");
    expect(copy.chainShare(1, 300)).toBe("Under 1% have an A");
    expect(copy.chainShare(5, 5)).toBe("100% have an A");
    expect(copy.chainShare(0, 5)).toBe("0% have an A");
  });

  it("has a short official line for rows", () => {
    expect(copy.officialShort("Excellent", 1)).toBe("Officially Excellent");
    expect(copy.officialShort("Not Rated", null)).toBe("Official rating: Not Rated");
    expect(copy.officialShort(null, null)).toBeNull();
  });

  it("says where a letter came from", () => {
    const r = { county: KING, metric: 2.5, inspectionsUsed: 4, overrideReason: null };
    expect(copy.whyLine({ ...r, tier: "A" })).toBe(
      "Its last 4 routine inspections averaged 2.5 red points. 5 or fewer is an A.",
    );
    expect(copy.whyLine({ ...r, tier: "C", overrideReason: "repeat_followups" })).toBe(
      "Its last 4 routine inspections averaged 2.5 red points. It also needed several follow-up visits lately, so it can't rate above a C.",
    );
    expect(copy.whyLine({ ...r, tier: "D", overrideReason: "recent_closure" })).toMatch(/closed it in the last 90 days/);
    expect(copy.whyLine({ ...r, tier: "B", metric: null })).toMatch(/Over 5 and up to 15 is a B\.$/);
    expect(copy.whyLine({ ...r, tier: "NEW" })).toMatch(/hasn't done enough routine inspections/);
    // The county may have done plenty. We only see the latest ones.
    expect(copy.whyLine({ ...r, tier: "NEW", shortHistory: true })).toMatch(/only posts its latest inspections/);
    expect(copy.whyLine({ ...r, tier: "UNRATED" })).toMatch(/can't rate this place/);
    expect(copy.whyLine({ ...r, tier: "UNRATED", metric: null, overrideReason: "missing_points" })).toBe(
      `${KING} failed this place at a recent inspection, and we don't have the points from it. We don't give a letter without them.`,
    );
    expect(copy.whyLine({ ...r, tier: "UNRATED", metric: null, overrideReason: "unclear_points" })).toBe(
      `${KING} lists the violations here but not how many points they cost. They could add up to two different letters, so we don't give one.`,
    );
  });

  it("names the trend with a word, never just a color", () => {
    expect(copy.trendText("improving")).toEqual({ arrow: "↑", word: "Improving" });
    expect(copy.trendText("steady")).toEqual({ arrow: "→", word: "Steady" });
    expect(copy.trendText("declining")).toEqual({ arrow: "↓", word: "Slipping" });
    expect(copy.trendText("not_enough_data")).toBeNull();
    expect(copy.trendText(null)).toBeNull();
  });

  it("explains confidence as a count of inspections", () => {
    expect(copy.confidenceLine(3)).toBe("Based on 3 routine inspections in the last 2 years.");
    expect(copy.confidenceLine(1)).toBe("Based on 1 routine inspection in the last 2 years.");
  });

  it("says NEW is about inspections, not the place", () => {
    expect(copy.tierName("NEW")).toBe("Not enough recent inspections");
    expect(copy.onRecordSince("2014-03-02", KING)).toBe("On King County's records since 2014.");
    expect(copy.onRecordSince(null, KING)).toBeNull();
    expect(copy.newExplainer("Snohomish County")).toMatch(/doesn't mean the place is new\. Snohomish County hasn't/);
  });

  it("knows when the two ratings differ", () => {
    expect(copy.ratingsDiffer("A", 1)).toBe(false);
    expect(copy.ratingsDiffer("A", 2)).toBe(true);
    expect(copy.ratingsDiffer("D", 3)).toBe(true);
    expect(copy.ratingsDiffer("NEW", 2)).toBe(false);
    expect(copy.ratingsDiffer("B", null)).toBe(false);
  });

  it("explains a difference with the facts it has", () => {
    expect(copy.whyDifferent({ tier: "A", metric: 2.5, inspections_used: 2 }, "Good", KING)).toBe(
      "Klybite looks at more than one inspection, so the ratings can differ. King County rates this place Good. Klybite gives it an A from an average of 2.5 red points over its last 2 routine inspections.",
    );
  });

  it("writes the closure line from the date", () => {
    expect(copy.closureLine("2026-11-18")).toBe("Closed by the health department on Nov 18, 2026.");
    expect(copy.closureLine(null)).toBe("Closed by the health department recently.");
  });

  it("reads a rating as one sentence for screen readers", () => {
    expect(
      copy.ratingSentence({
        name: "The Latona",
        tier: "B",
        nativeLabel: "Good",
        nativeRank: 2,
        recentlyClosed: false,
        lastInspection: "2026-10-02",
        now: NOW,
      }),
    ).toBe("The Latona. Klybite B. Officially Good.");
    expect(
      copy.ratingSentence({
        name: "Jersey Mike's",
        tier: "D",
        nativeLabel: "Needs To Improve",
        nativeRank: 4,
        recentlyClosed: true,
        lastInspection: "2024-05-21",
        now: NOW,
      }),
    ).toBe(
      "Jersey Mike's. Klybite D. Officially Needs To Improve. Closed by the health department recently. Last inspected 2 years 6 months ago.",
    );
    expect(
      copy.ratingSentence({
        name: "Azteca",
        tier: "NEW",
        nativeLabel: null,
        nativeRank: null,
        recentlyClosed: false,
        lastInspection: null,
        now: NOW,
      }),
    ).toBe("Azteca. Not enough recent inspections for a Klybite rating.");
  });

  it("has the map's small lines", () => {
    expect(copy.lastInspectedLine("2026-11-18")).toBe("Last inspected Nov 18, 2026");
    expect(copy.lastInspectedLine(null)).toBeNull();
    expect(copy.stackTitle(88)).toBe("88 places at this spot");
  });

  it("counts places for the filters and search", () => {
    expect(copy.showPlaces(0)).toBe("No places to show");
    expect(copy.showPlaces(1)).toBe("Show 1 place");
    expect(copy.showPlaces(7553)).toBe("Show 7,553 places");
    expect(copy.activeFilters(1)).toBe("Filters, 1 on");
    expect(copy.resultCount(1)).toBe("1 place");
    expect(copy.resultCount(1200)).toBe("1,200 places");
  });

  it("sums up a chain", () => {
    expect(copy.chainLead(291, 284, KING)).toBe("291 locations in King County. 284 rated.");
    expect(copy.chainLead(1, 1, "Snohomish County")).toBe("1 location in Snohomish County. 1 rated.");
    expect(copy.chainPercentileLine(50, KING)).toBe(
      "On average, its locations did as well as or better than 50% of chains in King County.",
    );
    expect(copy.chainPercentileLine(null, KING)).toBeNull();
    expect(copy.showingLine(1, 100, 1291)).toBe("Showing 1 to 100 of 1,291");
  });

  it("writes the feed lines", () => {
    expect(copy.inspectedOn("2026-11-23")).toBe("Inspected Nov 23, 2026");
    expect(copy.closedOnLine(null)).toBeNull();
    expect(copy.upFrom("C", "2025-11-19")).toBe("Up from a C in Nov 2025");
    expect(copy.upFrom("NEW", "2025-11-19")).toBe("Up from no rating in Nov 2025");
    expect(copy.closuresCount(1, [KING])).toBe("1 closure in King County in the last 30 days.");
    expect(copy.improvedCount(307)).toBe("307 places moved up to an A or B in the last 12 months.");
  });

  it("sums up an area", () => {
    expect(copy.areaTitle("zip", "98101")).toBe("ZIP 98101");
    expect(copy.areaTitle("city", "Seattle")).toBe("Seattle");
    expect(copy.areaLead(4902, 4223)).toBe("4,902 places. 4,223 rated.");
    expect(copy.violationShare(0.078)).toBe("Cited in 8% of inspections");
    expect(copy.violationShare(0.004)).toBe("Cited in less than 1% of inspections");
  });

  it("names the remembered maps app", () => {
    expect(copy.mapsAppLine("apple")).toBe("Directions open in Apple Maps on this device.");
  });

  it("names a place the way its county lists it", () => {
    expect(copy.listedAs("TAN DINH DELI", KING)).toBe("King County lists this place as TAN DINH DELI. Search for that name on their site.");
  });

  it("names up to three counties, then counts them", () => {
    expect(copy.countyList([])).toBe("county health departments");
    expect(copy.countyList([KING])).toBe("King County");
    expect(copy.countyList([KING, "Snohomish County"])).toBe("King County and Snohomish County");
    expect(copy.countyList(["A", "B", "C"])).toBe("A, B, and C");
    expect(copy.countyList(["A", "B", "C", "D"])).toBe("4 county health departments");
  });

  it("credits every county the data comes from", () => {
    expect(copy.attributionLine("2026-12-04T20:00:00Z", [KING, "Snohomish County"])).toBe(
      "Data from King County and Snohomish County, updated Dec 4, 2026",
    );
    expect(copy.attributionLine(null, [])).toBe("Data from county health departments");
  });

  it("says which counties are behind", () => {
    expect(copy.staleBanner([KING])).toBe("King County hasn't updated lately. Ratings may be behind.");
    expect(copy.staleBanner([KING, "Snohomish County"])).toBe(
      "King County and Snohomish County haven't updated lately. Ratings may be behind.",
    );
  });

  it("says which counties Klybite covers, or nothing when it doesn't know", () => {
    expect(copy.coversLine([KING, "Snohomish County"])).toBe(
      "Klybite covers King County and Snohomish County so far.",
    );
    expect(copy.coversLine([])).toBeNull();
  });

  it("never uses an em dash or a semicolon", () => {
    const outputs: string[] = [];
    const visit = (value: unknown) => {
      if (typeof value === "string") outputs.push(value);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    for (const value of [...Object.values(copy), ...Object.values(legal)]) {
      if (typeof value === "function") continue;
      visit(value);
    }
    outputs.push(
      copy.officialLine("Good", 2, KING) ?? "",
      copy.confidenceLine(2),
      copy.closureLine("2026-11-18"),
      copy.onRecordSince("2014-01-01", KING) ?? "",
      copy.whyDifferent({ tier: "B", metric: 10, inspections_used: 3 }, "Excellent", KING),
      copy.searchEmpty("latona"),
      copy.tierName("UNRATED"),
      copy.tierName("A"),
      copy.lastInspectedLine("2026-11-18") ?? "",
      copy.stackTitle(3),
      copy.chainLead(291, 284, KING),
      copy.chainPercentileLine(50, KING) ?? "",
      copy.showingLine(1, 100, 291),
      copy.areaLead(4902, 4223),
      copy.violationShare(0.078),
      copy.upFrom("D", "2025-11-19"),
      copy.closuresCount(6, [KING]),
      copy.improvedCount(307),
      copy.mapsAppLine("google"),
      copy.listedAs("TAN DINH DELI", KING),
      copy.newExplainer(KING),
      copy.unratedLine(KING),
      copy.unlistedTitle(KING),
      copy.shortHistoryNew(KING),
      copy.shortHistoryTitle(KING),
      copy.shortHistorySource(KING),
      copy.SHORT_HISTORY_DETAIL,
      copy.officialRecord(KING),
      copy.staleBanner([KING]),
      copy.coversLine([KING]) ?? "",
      copy.ownRating(KING),
      copy.ownRatingIntro(KING),
      copy.howCountyRates(KING),
      copy.contactCounty(KING),
      copy.searchCounty(KING),
      copy.countyList([]),
      copy.attributionLine("2026-12-04T20:00:00Z", [KING]),
      copy.reportSubject("Tan Dinh Deli", "k7gvt5uz"),
      copy.showPlaces(0),
      copy.showPlaces(7553),
      copy.activeFilters(2),
      copy.resultCount(20),
    );
    expect(outputs.length).toBeGreaterThan(20);
    for (const text of outputs) {
      expect(text, text).not.toMatch(/[—–;]/);
    }
  });
});

describe("words for a store", () => {
  it("says the mix, and says it shorter when they're all the same", () => {
    const mix = (m: Record<string, number>) => copy.storeMix(m).replaceAll("\u00a0", " ");
    expect(mix({ A: 7, B: 1 })).toBe("7 with an A and 1 with a B");
    expect(mix({ A: 1, B: 2, NEW: 3 })).toBe("1 with an A, 2 with a B, and 3 not rated yet");
    expect(mix({ A: 0, B: 4 })).toBe("all with a B");
    expect(copy.storeMix({ B: 2 })).toBe("all with\u00a0a\u00a0B");
    expect(mix({ NEW: 2 })).toBe("not rated yet");
  });

  it("only talks about counters for a chain that has them", () => {
    expect(copy.chainLead(58, 57, "King County", 291)).toBe(
      "58 locations in King County. 57 rated. Together they have 291 health permits, one for each counter.",
    );
    expect(copy.chainLead(3, 3, "King County")).toBe("3 locations in King County. 3 rated.");
    expect(copy.chainShare(3, 4, "counters")).toBe("75% of counters have an A");
    expect(copy.chainShare(3, 4)).toBe("75% have an A");
  });
});
