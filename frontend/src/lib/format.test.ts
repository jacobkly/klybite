import {
  ageLong,
  ageShort,
  displayName,
  formatDate,
  formatDistance,
  isAgeFlagged,
  monthsBetween,
  typeLabel,
  yearOf,
} from "./format";

const NOW = new Date("2026-11-25T12:00:00Z");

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
