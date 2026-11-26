// Formatting helpers. API dates are YYYY-MM-DD in the jurisdiction's local time.

/** King County's time zone. Moves to the jurisdiction once there's more than one. */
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
