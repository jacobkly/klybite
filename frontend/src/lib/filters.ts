// Filters (S4). The API's search and pins don't filter, so this runs on the device, over the
// pins on the map or the results of a search. Pure, so the counts are easy to test.
import type { Pin } from "./pins";
import { cleanQuery } from "./search";
import type { PlaceSummary, Tier } from "./types";

export type Within = "6m" | "12m";

export type Filters = {
  tier: Tier[];
  /**
   * Official rank as text ("1" to "4"), a county's own label for one without a rank
   * ("us-wa-kitsap.best"), or "none" for no official rating.
   */
  official: string[];
  type: string[];
  /** Counties by their slug, like "us-wa-king". */
  county: string[];
  /** Only places the health department closed recently. */
  closed: boolean;
  /** Only places inspected in the last 6 or 12 months. */
  within: Within | null;
};

export type Dim = keyof Filters;

/** Pins have no inspection date. */
export const MAP_DIMS: readonly Dim[] = ["tier", "official", "type", "county", "closed"];
/** Search results on the map have both: the closure flag from the pin and the date from the result. */
export const RESULT_DIMS: readonly Dim[] = ["tier", "official", "type", "county", "closed", "within"];

export const NO_FILTERS: Filters = Object.freeze({
  tier: [],
  official: [],
  type: [],
  county: [],
  closed: false,
  within: null,
}) as Filters;

export const TIERS: readonly Tier[] = ["A", "B", "C", "D", "NEW", "UNRATED"];
export const WITHIN: readonly Within[] = ["6m", "12m"];
export const NONE = "none";

/** Common types first. Types the API adds later go after these, A to Z. */
export const TYPE_ORDER: readonly string[] = [
  "restaurant",
  "food_truck",
  "bakery",
  "grocery",
  "market",
  "caterer",
  "school_lunch",
  "institution",
  "commissary",
  "lodging",
  "other",
];

const TYPE_SHAPE = /^[a-z][a-z_]{0,39}$/;
const COUNTY_SHAPE = /^[a-z]{2}(-[a-z0-9]+)+$/;
const RANK_SHAPE = /^[1-9][0-9]?$/;
const LABEL_SHAPE = /^[a-z]{2}(-[a-z0-9]+)+\.[a-z0-9-]{1,40}$/;
/** What King County publishes when it has no rating to give. */
const NOT_RATED = ["not-rated", "rating-not-available"];
const KEYS: readonly Dim[] = ["tier", "official", "type", "county", "closed", "within"];

/** What a filter needs to know about one place. Leave a field out if the source doesn't have it. */
export type Facts = {
  tier: Tier;
  official: number | null;
  /** The official label. It only matters when it has no rank. */
  officialLabel?: string | null;
  type: string | null;
  county?: string | null;
  closed?: boolean;
  inspected?: string | null;
};

export function factsFromPin(pin: Pin): Facts {
  const { tier, nativeRank: official, nativeLabel: officialLabel, type, county, recentlyClosed: closed } = pin;
  return { tier, official, officialLabel, type, county, closed };
}

export function factsFromSummary(place: PlaceSummary): Facts {
  return {
    tier: (place.klybite.tier ?? "UNRATED") as Tier,
    official: place.native.rank ?? null,
    officialLabel: place.native.label ?? null,
    type: place.type,
    county: place.jurisdiction.slug,
    inspected: place.last_inspection_date,
  };
}

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

function all(params: ParamSource, key: string): string[] {
  if (params instanceof URLSearchParams) return params.getAll(key);
  const v = params[key];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

/** Reads filters from the URL. Anything unknown, or not filterable on this screen, is dropped. */
export function parseFilters(params: ParamSource, dims: readonly Dim[]): Filters {
  const has = (d: Dim) => dims.includes(d);
  const within = all(params, "within").find((v): v is Within => (WITHIN as string[]).includes(v));
  return {
    tier: has("tier") ? sortTiers(all(params, "tier").filter((v): v is Tier => (TIERS as string[]).includes(v))) : [],
    official: has("official") ? sortOfficial(all(params, "official").filter(isOfficialKey)) : [],
    type: has("type") ? sortTypes(all(params, "type").filter((v) => TYPE_SHAPE.test(v))) : [],
    county: has("county") ? uniq(all(params, "county").filter((v) => COUNTY_SHAPE.test(v))).sort() : [],
    closed: has("closed") && all(params, "closed").includes("1"),
    within: has("within") ? (within ?? null) : null,
  };
}

export type MapParams = {
  initialId: string | null;
  initialFilters: Filters;
  openFilters: boolean;
  initialQuery: string;
  /** `view=map`: a wide screen shows the place's card, not the split. A phone starts on the map. */
  mapOnly: boolean;
  /** `view=list`: a phone starts on search, ready to type. */
  startList: boolean;
};

/**
 * What the map opens on: the place in `p`, the map's filters, the sheet if `filters=open`,
 * a search in `q` and how to show it in `view`.
 */
export function mapParams(params: ParamSource): MapParams {
  const ids = all(params, "p");
  const q = cleanQuery(all(params, "q"));
  return {
    initialId: ids.length === 1 ? ids[0] : null,
    initialFilters: parseFilters(params, q ? RESULT_DIMS : MAP_DIMS),
    openFilters: all(params, "filters").includes("open"),
    initialQuery: q,
    mapOnly: all(params, "view").includes("map"),
    startList: all(params, "view").includes("list"),
  };
}

/** A copy of the params with the filters swapped in. Everything else, like `p` or `q`, stays. */
export function writeFilters(params: URLSearchParams, f: Filters): URLSearchParams {
  const out = new URLSearchParams(params);
  for (const key of KEYS) out.delete(key);
  for (const [k, v] of filterEntries(f)) out.append(k, v);
  return out;
}

export function filterEntries(f: Filters): [string, string][] {
  const out: [string, string][] = [];
  for (const v of f.tier) out.push(["tier", v]);
  for (const v of f.official) out.push(["official", v]);
  for (const v of f.type) out.push(["type", v]);
  for (const v of f.county) out.push(["county", v]);
  if (f.closed) out.push(["closed", "1"]);
  if (f.within) out.push(["within", f.within]);
  return out;
}

export function activeCount(f: Filters): number {
  return filterEntries(f).length;
}

type ListDim = "tier" | "official" | "type" | "county";

const SORT: Record<ListDim, (values: string[]) => string[]> = {
  tier: (v) => sortTiers(v as Tier[]),
  official: sortOfficial,
  type: sortTypes,
  county: (v) => [...v].sort(),
};

/** Turns one option on or off. The list stays in display order. */
export function toggle<K extends ListDim>(f: Filters, dim: K, value: Filters[K][number]): Filters {
  const list = f[dim] as string[];
  const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  return { ...f, [dim]: SORT[dim](next) };
}

export function setWithin(f: Filters, within: Within | null): Filters {
  return { ...f, within };
}

export function setClosed(f: Filters, closed: boolean): Filters {
  return { ...f, closed };
}

/** The day `months` before `now`, as YYYY-MM-DD, to compare with inspection dates. */
function monthsBack(now: Date, months: number): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, now.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

type Test = (x: Facts) => boolean;

/** One test per active group. A place has to pass every group, and any value inside one. */
function tests(f: Filters, now: Date): Partial<Record<Dim, Test>> {
  const t: Partial<Record<Dim, Test>> = {};
  if (f.tier.length) t.tier = (x) => f.tier.includes(x.tier);
  if (f.official.length) t.official = (x) => f.official.includes(officialKeyOf(x));
  if (f.type.length) t.type = (x) => x.type !== null && f.type.includes(x.type);
  if (f.county.length) t.county = (x) => Boolean(x.county && f.county.includes(x.county));
  if (f.closed) t.closed = (x) => x.closed === true;
  if (f.within) {
    const since = monthsBack(now, f.within === "6m" ? 6 : 12);
    t.within = (x) => Boolean(x.inspected && x.inspected >= since);
  }
  return t;
}

function isOfficialKey(v: string): boolean {
  return v === NONE || RANK_SHAPE.test(v) || LABEL_SHAPE.test(v);
}

/**
 * The filter value for an official label. Ranked labels go by rank. One without a rank only means
 * something in its own county, so the county is part of it.
 */
export function officialKey(rank: number | null | undefined, label?: string | null, county?: string | null): string {
  if (rank) return String(rank);
  const words = label?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return words && county && !NOT_RATED.includes(words) ? `${county}.${words}` : NONE;
}

/** The counties to bring into view: the picked ones, or the ones whose own labels are picked. */
export function countiesPicked(f: Filters): string[] {
  if (f.county.length) return f.county;
  return f.official.every((v) => LABEL_SHAPE.test(v)) ? uniq(f.official.map((v) => v.split(".")[0])) : [];
}

const officialKeyOf = (x: Facts) => officialKey(x.official, x.officialLabel, x.county);

export function matches(x: Facts, f: Filters, now: Date = new Date()): boolean {
  return Object.values(tests(f, now)).every((test) => test(x));
}

/** One place, or the counters of a store. A store counts when any one of its counters does. */
export type PlaceFacts = Facts | readonly Facts[];

const factsList = (x: PlaceFacts): readonly Facts[] => (Array.isArray(x) ? x : [x as Facts]);

export function applyFilters<T>(
  items: readonly T[],
  facts: (item: T) => PlaceFacts,
  f: Filters,
  now: Date = new Date(),
): T[] {
  const active = Object.values(tests(f, now));
  if (!active.length) return [...items];
  return items.filter((item) => factsList(facts(item)).some((x) => active.every((test) => test(x))));
}

export type Counts = {
  /** How many places pass every filter. */
  total: number;
  tier: Partial<Record<Tier, number>>;
  official: Record<string, number>;
  type: Record<string, number>;
  county: Record<string, number>;
  closed: number;
  within: Partial<Record<Within, number>>;
};

function bump(rec: Record<string, number>, key: string) {
  rec[key] = (rec[key] ?? 0) + 1;
}

/**
 * Counts for every option, the way shops do it. An option's count is how many places you'd
 * see if you added it, so a group never narrows its own counts, only the other groups'. A store
 * counts once for each option its counters have.
 */
export function countOptions(items: readonly PlaceFacts[], f: Filters, now: Date = new Date()): Counts {
  const t = tests(f, now);
  const active = Object.entries(t) as [Dim, Test][];
  const counts: Counts = { total: 0, tier: {}, official: {}, type: {}, county: {}, closed: 0, within: {} };
  const six = monthsBack(now, 6);
  const twelve = monthsBack(now, 12);

  for (const item of items) {
    const seen = new Set<string>();
    const once = (key: string, add: () => void) => {
      if (seen.has(key)) return;
      seen.add(key);
      add();
    };
    for (const x of factsList(item)) {
      const failed = active.filter(([, test]) => !test(x));
      if (failed.length > 1) continue;
      const miss = failed[0]?.[0];
      if (!miss) once("total", () => (counts.total += 1));
      // A place that only misses one group still counts toward that group's options.
      const option = (d: Dim, value: string, add: () => void) => {
        if (miss === undefined || miss === d) once(`${d} ${value}`, add);
      };
      const official = officialKeyOf(x);
      const { type, county, inspected } = x;
      option("tier", x.tier, () => bump(counts.tier, x.tier));
      option("official", official, () => bump(counts.official, official));
      if (type) option("type", type, () => bump(counts.type, type));
      if (county) option("county", county, () => bump(counts.county, county));
      if (x.closed) option("closed", "", () => (counts.closed += 1));
      if (inspected && inspected >= six) option("within", "6m", () => bump(counts.within, "6m"));
      if (inspected && inspected >= twelve) option("within", "12m", () => bump(counts.within, "12m"));
    }
  }
  return counts;
}

export type Present = {
  tier: Tier[];
  official: string[];
  type: string[];
  county: string[];
  closed: boolean;
  within: boolean;
};

/** Which options exist at all in this data, in display order. Options with none are left out. */
export function optionsIn(items: readonly PlaceFacts[]): Present {
  const tier = new Set<Tier>();
  const official = new Set<string>();
  const type = new Set<string>();
  const county = new Set<string>();
  let closed = false;
  let within = false;
  for (const x of items.flatMap(factsList)) {
    tier.add(x.tier);
    official.add(officialKeyOf(x));
    if (x.type) type.add(x.type);
    if (x.county) county.add(x.county);
    if (x.closed) closed = true;
    if (x.inspected) within = true;
  }
  return {
    tier: sortTiers([...tier]),
    official: sortOfficial([...official]),
    type: sortTypes([...type]),
    county: [...county].sort(),
    closed,
    within,
  };
}

function sortTiers(values: Tier[]): Tier[] {
  return uniq(values).sort((a, b) => TIERS.indexOf(a) - TIERS.indexOf(b));
}

/** Ranks low to high, then the counties' own labels A to Z, then "none". */
function sortOfficial(values: string[]): string[] {
  const at = (v: string) => (v === NONE ? 1000 : RANK_SHAPE.test(v) ? Number(v) : 100);
  return uniq(values).sort((a, b) => at(a) - at(b) || a.localeCompare(b));
}

function sortTypes(values: string[]): string[] {
  const at = (v: string) => {
    const i = TYPE_ORDER.indexOf(v);
    return i === -1 ? TYPE_ORDER.length : i;
  };
  return uniq(values).sort((a, b) => at(a) - at(b) || a.localeCompare(b));
}
