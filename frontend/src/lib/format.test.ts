import {
  ageLong,
  areaSlug,
  cityLine,
  formatAddress,
  formatMonth,
  inspectionType,
  redPoints,
  seatingLabel,
  ageShort,
  displayName,
  formatDate,
  formatDayIn,
  formatDistance,
  isAgeFlagged,
  hasHappened,
  monthsBetween,
  typeLabel,
  yearOf,
} from "./format";

const NOW = new Date("2026-11-25T12:00:00Z");

describe("formatDayIn", () => {
  it("dates a timestamp on the local calendar", () => {
    // 02:35 UTC on Nov 26 is still the evening of Nov 25 in Seattle.
    expect(formatDayIn("2026-11-26T02:35:56.723848Z", "America/Los_Angeles")).toBe("Nov 25, 2026");
    expect(formatDayIn("2026-11-25T15:16:32Z", "America/Los_Angeles")).toBe("Nov 25, 2026");
  });

  it("falls back to UTC for an unknown zone and hides bad input", () => {
    expect(formatDayIn("2026-11-26T02:35:56Z", "Mars/Olympus")).toBe("Nov 26, 2026");
    expect(formatDayIn("not a date", "UTC")).toBeNull();
    expect(formatDayIn(null, "UTC")).toBeNull();
  });
});

describe("formatDate", () => {
  it("formats a local date without shifting the day", () => {
    expect(formatDate("2026-11-18")).toBe("Nov 18, 2026");
    expect(formatDate("2026-01-01")).toBe("Jan 1, 2026");
  });

  it("returns null for missing or bad input", () => {
    expect(formatDate(null)).toBeNull();
    expect(formatDate("not a date")).toBeNull();
  });
});

describe("yearOf", () => {
  it("reads the year", () => {
    expect(yearOf("2014-03-02")).toBe(2014);
    expect(yearOf(null)).toBeNull();
  });
});

describe("hasHappened", () => {
  it("goes by the day in Seattle", () => {
    const lateEvening = new Date("2026-12-29T05:00:00Z"); // 9 pm on Dec 28
    expect(hasHappened("2026-12-28", lateEvening)).toBe(true);
    expect(hasHappened("2026-12-29", lateEvening)).toBe(false);
  });

  it("is false without a date", () => {
    expect(hasHappened(null, new Date())).toBe(false);
  });
});

describe("monthsBetween", () => {
  it("counts whole months", () => {
    expect(monthsBetween("2025-05-21", NOW)).toBe(18);
    expect(monthsBetween("2025-11-26", NOW)).toBe(11);
    expect(monthsBetween("2025-11-25", NOW)).toBe(12);
  });
});

describe("age flag", () => {
  it("shows only when the last inspection is more than 12 months old", () => {
    expect(isAgeFlagged("2025-11-25", NOW)).toBe(false);
    expect(isAgeFlagged("2025-11-24", NOW)).toBe(true);
    expect(isAgeFlagged("2026-02-10", NOW)).toBe(false);
    expect(isAgeFlagged(null, NOW)).toBe(false);
  });

  it("says the time in plain words", () => {
    expect(ageLong("2025-05-21", NOW)).toBe("Last inspected 1 year 6 months ago");
    expect(ageLong("2024-11-20", NOW)).toBe("Last inspected 2 years ago");
    expect(ageLong("2024-10-20", NOW)).toBe("Last inspected 2 years 1 month ago");
    expect(ageLong("2026-11-18", NOW)).toBe("Last inspected 7 days ago");
    expect(ageLong("2026-11-25", NOW)).toBe("Last inspected today");
    expect(ageLong("2026-09-01", NOW)).toBe("Last inspected 2 months ago");
  });

  it("has a short form for cards", () => {
    expect(ageShort("2025-05-21", NOW)).toBe("1.5 years since last inspection");
    expect(ageShort("2025-10-01", NOW)).toBe("1 year since last inspection");
    expect(ageShort("2023-11-01", NOW)).toBe("3 years since last inspection");
  });
});

describe("formatDistance", () => {
  it("uses feet when close", () => {
    expect(formatDistance(29)).toBe("100 ft");
    expect(formatDistance(140)).toBe("460 ft");
  });

  it("uses miles past a tenth of a mile", () => {
    expect(formatDistance(500)).toBe("0.3 mi");
    expect(formatDistance(1609)).toBe("1 mi");
    expect(formatDistance(2414)).toBe("1.5 mi");
    expect(formatDistance(25000)).toBe("16 mi")
  });

  it("is null without a distance", () => {
    expect(formatDistance(null)).toBeNull();
    expect(formatDistance(undefined)).toBeNull();
  });
});

describe("displayName", () => {
  it("prefers the api's display name", () => {
    expect(displayName({ name: "TAN DINH DELI", display_name: "Tan Dinh Deli" })).toBe(
      "Tan Dinh Deli",
    );
  });

  it("falls back to softer casing of the official name", () => {
    expect(displayName({ name: "PHO 7", display_name: null })).toBe("Pho 7");
    expect(displayName({ name: "MCDONALD'S #123", display_name: null })).toBe("Mcdonald's #123");
  });
});

describe("typeLabel", () => {
  it("names every place type", () => {
    expect(typeLabel("restaurant")).toBe("Restaurant");
    expect(typeLabel("food_truck")).toBe("Food truck");
    expect(typeLabel("market")).toBe("Meat and fish market");
    expect(typeLabel("school_lunch")).toBe("School lunch program");
    expect(typeLabel("something_new")).toBe("Something new");
    expect(typeLabel(null)).toBeNull();
  });
});

describe("formatAddress", () => {
  it("softens the all-caps address but keeps directions and unit numbers", () => {
    expect(formatAddress("4130 ROOSEVELT WAY NE")).toBe("4130 Roosevelt Way NE");
    expect(formatAddress("303 12TH AVE S")).toBe("303 12th Ave S");
    expect(formatAddress("17313 SE 270TH PL, 102")).toBe("17313 SE 270th Pl, 102");
    expect(formatAddress("808 HOWELL ST, STE 200")).toBe("808 Howell St, Ste 200");
    expect(formatAddress(null)).toBeNull();
  });

  it("writes the city line with the state", () => {
    expect(cityLine({ city: "Seattle", zip: "98105" })).toBe("Seattle, WA 98105");
    expect(cityLine({ city: "Kent", zip: null })).toBe("Kent, WA");
    expect(cityLine({ city: null, zip: null })).toBeNull();
  });
});

describe("seatingLabel", () => {
  it("names each seating band", () => {
    expect(seatingLabel("0-12")).toBe("Up to 12 seats");
    expect(seatingLabel("13-50")).toBe("13 to 50 seats");
    expect(seatingLabel("151-250")).toBe("151 to 250 seats");
    expect(seatingLabel("> 250")).toBe("More than 250 seats");
    expect(seatingLabel(null)).toBeNull();
  });
});

describe("redPoints", () => {
  it("rounds to one decimal and counts singular", () => {
    expect(redPoints(10.09)).toBe("10.1 red points");
    expect(redPoints(5)).toBe("5 red points");
    expect(redPoints(1)).toBe("1 red point");
    expect(redPoints(0)).toBe("0 red points");
    expect(redPoints(null)).toBeNull();
  });
});

describe("inspectionType", () => {
  it("names each kind of visit", () => {
    expect(inspectionType("routine")).toBe("Routine inspection");
    expect(inspectionType("follow_up")).toBe("Return inspection");
    expect(inspectionType("educational")).toBe("Educational visit");
    expect(inspectionType("complaint")).toBe("Complaint inspection");
  });
});

describe("formatMonth", () => {
  it("writes a month and year", () => {
    expect(formatMonth("2025-07-21")).toBe("Jul 2025");
    expect(formatMonth(null)).toBeNull();
  });
});

describe("areaSlug", () => {
  it("turns a city name into the area key", () => {
    expect(areaSlug("Seattle")).toBe("seattle");
    expect(areaSlug("Mercer Island")).toBe("mercer-island");
    expect(areaSlug("SeaTac")).toBe("seatac");
  });
});
