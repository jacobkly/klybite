// Formatting helpers. API dates are YYYY-MM-DD in the jurisdiction's local time.

/** Every county so far is in Washington. Moves to the jurisdiction once one isn't on Pacific time. */
const TIME_ZONE = "America/Los_Angeles";

type Ymd = { y: number; m: number; d: number };

function parseYmd(value: string | null | undefined): Ymd | null {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function today(now: Date): Ymd {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parseYmd(parts) as Ymd;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Nov 18, 2026". */
export function formatDate(value: string | null | undefined): string | null {
  const ymd = parseYmd(value);
  return ymd ? dateFormat.format(new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d))) : null;
}

/** "Nov 25, 2026" for a timestamp, on the calendar of the given time zone. */
export function formatDayIn(timestamp: string | null | undefined, timeZone: string): string | null {
  if (!timestamp) return null;
  const when = new Date(timestamp);
  if (Number.isNaN(when.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(when);
  } catch {
    return dateFormat.format(when);
  }
}

const monthFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" });

/** "Jul 2025". */
export function formatMonth(value: string | null | undefined): string | null {
  const ymd = parseYmd(value);
  return ymd ? monthFormat.format(new Date(Date.UTC(ymd.y, ymd.m - 1, 1))) : null;
}

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });

/** Whether a source's date has happened yet. A later one is a typo at the source. */
export function hasHappened(date: string | null | undefined, now: Date): boolean {
  return Boolean(date) && date! <= dayFormat.format(now);
}

export function yearOf(value: string | null | undefined): number | null {
  return parseYmd(value)?.y ?? null;
}

/** Whole months from a date until today. */
export function monthsBetween(value: string, now: Date = new Date()): number {
  const from = parseYmd(value);
  if (!from) return 0;
  const to = today(now);
  return (to.y - from.y) * 12 + (to.m - from.m) - (to.d < from.d ? 1 : 0);
}

function daysBetween(value: string, now: Date): number {
  const from = parseYmd(value);
  if (!from) return 0;
  const to = today(now);
  return Math.round((Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 864e5);
}

/** True once the last inspection is more than 12 months old. */
export function isAgeFlagged(value: string | null | undefined, now: Date = new Date()): boolean {
  const from = parseYmd(value);
  if (!from) return false;
  const to = today(now);
  const yearOn = [from.y + 1, from.m, from.d];
  const t = [to.y, to.m, to.d];
  for (let i = 0; i < 3; i++) {
    if (t[i]! !== yearOn[i]!) return t[i]! > yearOn[i]!;
  }
  return false;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Last inspected 1 year 6 months ago". */
export function ageLong(value: string, now: Date = new Date()): string {
  const months = monthsBetween(value, now);
  if (months <= 0) {
    const days = daysBetween(value, now);
    return days <= 0 ? "Last inspected today" : `Last inspected ${plural(days, "day")} ago`;
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [years ? plural(years, "year") : "", rest ? plural(rest, "month") : ""];
  return `Last inspected ${parts.filter(Boolean).join(" ")} ago`;
}

/** "1.5 years since last inspection", rounded down to the half year. For cards. */
export function ageShort(value: string, now: Date = new Date()): string {
  const years = Math.floor(monthsBetween(value, now) / 6) / 2;
  return `${years === 1 ? "1 year" : `${years} years`} since last inspection`;
}

const FEET_PER_METER = 3.28084;
const METERS_PER_MILE = 1609.344;

/** Straight-line distance in US units: "460 ft", "0.3 mi", "16 mi". */
export function formatDistance(meters: number | null | undefined): string | null {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return null;
  if (meters < METERS_PER_MILE / 10) {
    return `${Math.max(10, Math.round((meters * FEET_PER_METER) / 10) * 10)} ft`;
  }
  const miles = meters / METERS_PER_MILE;
  const text = miles < 10 ? String(Number(miles.toFixed(1))) : String(Math.round(miles));
  return `${text} mi`;
}

/** The friendlier name when the API has one, else a softer casing of the official name. */
export function displayName(place: { name: string; display_name?: string | null }): string {
  if (place.display_name) return place.display_name;
  return place.name.toLowerCase().replace(/(^|\s)(\S)/g, (_, space: string, ch: string) => space + ch.toUpperCase());
}

const TYPE_LABELS: Record<string, string> = {
  restaurant: "Restaurant",
  food_truck: "Food truck",
  bakery: "Bakery",
  grocery: "Grocery",
  market: "Meat and fish market",
  caterer: "Caterer",
  institution: "Institution",
  school_lunch: "School lunch program",
  commissary: "Commissary kitchen",
  lodging: "Lodging",
  other: "Other",
};

export function typeLabel(type: string | null | undefined): string | null {
  if (!type) return null;
  const known = TYPE_LABELS[type];
  if (known) return known;
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const DIRECTIONS = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW"]);

/** "4130 ROOSEVELT WAY NE" to "4130 Roosevelt Way NE". Directions stay in capitals. */
export function formatAddress(line: string | null | undefined): string | null {
  if (!line) return null;
  return line.replace(/[A-Za-z0-9']+/g, (word) => {
    const upper = word.toUpperCase();
    if (DIRECTIONS.has(upper)) return upper;
    if (/^\d/.test(word)) return word.toLowerCase();
    return upper.charAt(0) + upper.slice(1).toLowerCase();
  });
}

export const STATE = "WA";

export function cityLine(area: { city?: string | null; zip?: string | null }): string | null {
  if (!area.city) return null;
  return area.zip ? `${area.city}, ${STATE} ${area.zip}` : `${area.city}, ${STATE}`;
}

export function seatingLabel(band: string | null | undefined): string | null {
  if (!band) return null;
  const more = band.match(/^>\s*(\d+)$/);
  if (more) return `More than ${more[1]} seats`;
  const range = band.match(/^(\d+)\s*-\s*(\d+)$/);
  if (!range) return `${band} seats`;
  return range[1] === "0" ? `Up to ${range[2]} seats` : `${range[1]} to ${range[2]} seats`;
}

/** Average red points, the number Klybite's rating is built on. */
export function redPoints(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const n = Number(value.toFixed(1));
  return `${n} red ${n === 1 ? "point" : "points"}`;
}

const INSPECTION_TYPES: Record<string, string> = {
  routine: "Routine inspection",
  follow_up: "Return inspection",
  educational: "Educational visit",
};

export function inspectionType(type: string): string {
  return INSPECTION_TYPES[type] ?? `${typeLabel(type)} inspection`;
}

/** The key the API uses for a city area page. */
export function areaSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
