// Every user-facing sentence that depends on data lives here, so the tone stays consistent.
// Rules: plain and short, no em dashes, no semicolons, never oversell, point to the official record.
import { isBusy } from "./api";
import { ageLong, formatDate, formatMonth, isAgeFlagged, yearOf } from "./format";
import { SEARCH_LIMIT } from "./search";
import type { Tier } from "./types";

/**
 * Where Klybite works, for copy that can't wait for data, like the home page. Copy about one place
 * names its own county, which comes with the place. Say "starting with" or "in Washington counties",
 * never all of Washington, since some counties aren't on the map yet.
 */
export const COVERAGE = "Washington counties";

/**
 * Page titles and descriptions for search results, with the words people type. The place name comes
 * first on a place page, since that's what they look for.
 */
export const SEO = {
  home: "Restaurant inspections for Seattle and Washington counties",
  description: `Look up health inspection results and ratings for restaurants, starting with ${COVERAGE}. Free, and built from public county records.`,
  feed: (title: string) => `${title} in ${COVERAGE}`,
  place: (name: string, city: string | null | undefined) =>
    `${name} health inspections${city ? `, ${city}` : ""}`,
  placeAbout: (name: string, where: string) => `Health inspection results for ${name} in ${where}.`,
  area: (where: string) => `Restaurant inspections in ${where}`,
  areaAbout: (where: string) => `Health inspection results and ratings for places to eat in ${where}.`,
  chain: (name: string, county: string) => `${name} health inspections in ${county}`,
} as const;

/** "Washington" from "King County, Washington". Null when the name has no state in it. */
export function stateOf(county: string | undefined): string | null {
  return county?.match(/, ([^,]+)$/)?.[1] ?? null;
}

/** "Renton, Washington", or whichever part we know. */
export function inState(place: string, county: string | undefined): string {
  return [place, stateOf(county)].filter(Boolean).join(", ");
}

const listFormat = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" });

/** Past this many counties a line says how many there are instead of naming them. */
const NAMED_COUNTIES = 3;

/** "King County and Snohomish County". Falls back to words that are always true. */
export function countyList(counties: readonly string[]): string {
  if (counties.length === 0) return "county health departments";
  if (counties.length > NAMED_COUNTIES) return `${counties.length} county health departments`;
  return listFormat.format(counties);
}

export const TIER_NAMES: Record<Tier, string> = {
  A: "Klybite A",
  B: "Klybite B",
  C: "Klybite C",
  D: "Klybite D",
  NEW: "Not enough recent inspections",
  UNRATED: "Not rated by Klybite",
};

export function tierName(tier: Tier): string {
  return TIER_NAMES[tier];
}

export function isLetter(tier: Tier): tier is "A" | "B" | "C" | "D" {
  return tier === "A" || tier === "B" || tier === "C" || tier === "D";
}

/** "Officially Good · King County". The label is never reworded. */
export function officialLine(
  label: string | null | undefined,
  rank: number | null | undefined,
  county: string,
): string | null {
  const words = officialShort(label, rank);
  return words ? `${words} · ${county}` : null;
}

/** "Officially Good", for rows where the county is already clear. */
export function officialShort(label: string | null | undefined, rank: number | null | undefined): string | null {
  if (!label) return null;
  return rank ? `Officially ${label}` : `Official rating: ${label}`;
}

/**
 * A few words to go with each letter. "Lately" because only the last 2 years count.
 * DRAFT: waiting for Jacob's OK.
 */
const TIER_WORDS: Record<Tier, string> = {
  A: "Few problems lately",
  B: "Some problems lately",
  C: "Many problems lately",
  D: "Serious problems lately",
  NEW: "Not enough inspections yet",
  UNRATED: "Not rated by Klybite",
};

export function tierWords(tier: Tier): string {
  return TIER_WORDS[tier];
}

export type TrendDirection = "improving" | "steady" | "declining" | "not_enough_data";

const TRENDS: Record<Exclude<TrendDirection, "not_enough_data">, { arrow: string; word: string }> = {
  improving: { arrow: "↑", word: "Improving" },
  steady: { arrow: "→", word: "Steady" },
  declining: { arrow: "↓", word: "Slipping" },
};

export function trendText(direction: string | null | undefined): { arrow: string; word: string } | null {
  if (!direction || !(direction in TRENDS)) return null;
  return TRENDS[direction as keyof typeof TRENDS];
}

export function confidenceLine(inspectionsUsed: number): string {
  const word = inspectionsUsed === 1 ? "inspection" : "inspections";
  return `Based on ${inspectionsUsed} routine ${word} in the last 2 years.`;
}

export const NEW_LINE = "Not enough recent inspections for a Klybite rating yet.";

export function newExplainer(county: string): string {
  return `This doesn't mean the place is new. ${county} hasn't done enough routine inspections here lately for us to rate it.`;
}

/** For a county that only posts its latest inspections. The place may have had plenty, we just can't see them. */
export function shortHistoryNew(county: string): string {
  return `This doesn't mean the place is new. ${county} only posts its latest inspections, and we need two routine ones for a letter.`;
}

export function shortHistoryTitle(county: string): string {
  return `${county} only posts recent inspections.`;
}

export const SHORT_HISTORY_DETAIL =
  "Older ones leave its site, so most places here show just one. We save each new inspection, and letters will come as they add up.";

/** On the About page, under the source. */
export function shortHistorySource(county: string): string {
  return `${county} only posts its recent inspections. Places it hasn't inspected lately are missing, and most of the others have too few for a letter yet.`;
}

export function unratedLine(county: string): string {
  return `Klybite can't rate this place from the data ${county} publishes.`;
}

export function onRecordSince(firstInspection: string | null | undefined, county: string): string | null {
  const year = yearOf(firstInspection);
  return year ? `On ${county}'s records since ${year}.` : null;
}

/** Klybite's A to D lines up with an official rating's ranks 1 to 4, which is how King County's work. */
const TIER_RANK = { A: 1, B: 2, C: 3, D: 4 } as const;

export function ratingsDiffer(tier: Tier, nativeRank: number | null | undefined): boolean {
  if (!isLetter(tier) || !nativeRank) return false;
  return TIER_RANK[tier] !== nativeRank;
}

export const WHY_DIFFERENT = "Why different?";

const points = (n: number) => `${Number(n.toFixed(1))} red ${n === 1 ? "point" : "points"}`;

const LETTER_RULES = {
  A: "5 or fewer is an A.",
  B: "Over 5 and up to 15 is a B.",
  C: "Over 15 and up to 35 is a C.",
  D: "Over 35 is a D.",
} as const;

/** What sits next to a letter on a sign: the numbers it came from and the rule that turned them into it. */
export function whyLine(r: {
  tier: Tier;
  county: string;
  metric: number | null;
  inspectionsUsed: number;
  overrideReason: string | null;
  shortHistory?: boolean;
}): string {
  if (r.tier === "NEW") return r.shortHistory ? shortHistoryNew(r.county) : newExplainer(r.county);
  if (r.overrideReason === "missing_points") {
    return `${r.county} failed this place at a recent inspection, and we don't have the points from it. We don't give a letter without them.`;
  }
  if (r.overrideReason === "unclear_points") {
    return `${r.county} lists the violations here but not how many points they cost. They could add up to two different letters, so we don't give one.`;
  }
  if (!isLetter(r.tier)) return unratedLine(r.county);
  if (r.overrideReason === "recent_closure") {
    return "The health department closed it in the last 90 days. That makes it a D, whatever its other inspections say.";
  }
  if (r.metric === null || r.inspectionsUsed === 0) return `This comes from its average red points. ${LETTER_RULES[r.tier]}`;
  const used = r.inspectionsUsed === 1 ? "last routine inspection" : `last ${r.inspectionsUsed} routine inspections`;
  const average = `Its ${used} averaged ${points(r.metric)}.`;
  // The API only sends this when the points alone would have earned a better letter
  return r.overrideReason === "repeat_followups"
    ? `${average} It also needed several follow-up visits lately, so it can't rate above a C.`
    : `${average} ${LETTER_RULES[r.tier]}`;
}

/** Every rating has the official result under it. Some counties don't publish one. */
export function noOfficialLine(county: string): string {
  return `${county} doesn't publish its own rating for this place.`;
}

export function ownResult(county: string): string {
  return `${county}'s own result`;
}

export function whyDifferent(
  rating: { tier: string; metric: number | null; inspections_used: number },
  nativeLabel: string,
  county: string,
): string {
  const lines = [
    "Klybite looks at more than one inspection, so the ratings can differ.",
    `${county} rates this place ${nativeLabel}.`,
  ];
  if (rating.metric !== null) {
    const used = rating.inspections_used === 1 ? "inspection" : `${rating.inspections_used} routine inspections`;
    lines.push(
      `Klybite gives it ${rating.tier === "A" ? "an" : "a"} ${rating.tier} from an average of ${points(rating.metric)} over its last ${used}.`,
    );
  }
  return lines.join(" ");
}

export function closureLine(closedOn: string | null | undefined): string {
  const date = formatDate(closedOn);
  return date
    ? `Closed by the health department on ${date}.`
    : "Closed by the health department recently.";
}

export const CLOSURE_ADVICE = "Check the official record before you go.";
export const CLOSED_TAG = "Closed";
/** The county took the place out of its data and doesn't say why, so we don't guess. */
export function unlistedTitle(county: string): string {
  return `${county} no longer lists this place.`;
}
export const UNLISTED_DETAIL = "It may have closed, moved or changed its permit. This is the last record we have.";

export function officialRecord(county: string): string {
  return `See the official record on ${county}'s site.`;
}

/** Names only the counties that are behind. */
export function staleBanner(counties: readonly string[]): string {
  return `${countyList(counties)} ${counties.length === 1 ? "hasn't" : "haven't"} updated lately. Ratings may be behind.`;
}

export const BUSY = "Klybite is busy right now. Try again in a minute.";
export const OFFLINE = "You're offline. Showing what's already loaded.";
/** Read out once while a page's shapes show. */
export const LOADING = "Loading";

/** What to say when a request fails: the busy line for a 429, otherwise the usual line for that spot. */
export function errorLine(err: unknown, fallback: string): string {
  return isBusy(err) ? BUSY : fallback;
}

/** The page shown when a page throws. */
export const ERROR_PAGE = {
  title: "Something went wrong.",
  body: "This page didn't load. Try again, or come back in a few minutes.",
  busyTitle: "Klybite is busy right now.",
  busyBody: "Try again in a minute. This page will also try again on its own.",
  retry: "Try again",
} as const;
export const NO_LOCATION = "No map location";
export const FOOD_TRUCK_NO_LOCATION = "Mobile food truck";
export const NO_FILTER_RESULTS = "No places match these filters.";
export const CLEAR_FILTERS = "Clear filters";
export const NOT_FOUND_TITLE = "We couldn't find that place.";
export const NOT_FOUND_BODY = "It may have moved or the link may be wrong. Try a search.";

export const DIRECTIONS = {
  button: "Directions",
  sheetTitle: "Open in",
  apple: "Apple Maps",
  google: "Google Maps",
} as const;

export const SHARE = {
  open: "See inspection history",
  image: "Health inspection ratings from public records",
} as const;

export const CHAIN = {
  eyebrow: "Chain",
  byName:
    "Grouped by name. These places share a name but may not be one business.",
  summary: "How the locations rate",
  /** When the county rates each counter of a store on its own. */
  summaryCounters: "How their counters rate",
  average: "Average per location:",
  averageCounters: "Average per counter:",
  best: "Best rated locations",
  worst: "Lowest rated locations",
  all: "All locations",
  sortLabel: "Sort locations",
  sorts: { best: "Best first", worst: "Lowest first", name: "A to Z" },
  listFailed: "Couldn't load the locations. Try again in a moment.",
  pastEnd: "No locations on this page.",
  elsewhere: "Also in",
} as const;

export function chainLead(locations: number, rated: number, county: string, permits = locations): string {
  const n = locations.toLocaleString("en-US");
  return `${n} ${locations === 1 ? "location" : "locations"} in ${county}. ${rated.toLocaleString("en-US")} rated.${
    permits > locations ? ` Together they have ${permits.toLocaleString("en-US")} health permits, one for each counter.` : ""
  }`;
}

export function chainPercentileLine(percentile: number | null | undefined, county: string): string | null {
  if (percentile === null || percentile === undefined) return null;
  return `On average, its locations did as well as or better than ${percentile}% of chains in ${county}.`;
}

export function showingLine(from: number, to: number, total: number): string {
  return `Showing ${from.toLocaleString("en-US")} to ${to.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
}

export const AREA = {
  summary: "How places here rate",
  top: "Top rated here",
  violations: "Most common violations",
  violationsNote: "In the health department's own words.",
  byBoundary: "Counts the places inside the area's boundary.",
  byAddress: "Counts places by the city or ZIP in their address.",
  avgHere: "Average here:",
  routine: "Routine inspections in the last 2 years:",
  closures: "Closures in the last 12 months:",
} as const;

/** "ZIP 98101" for a ZIP, the plain name for everything else. */
export function areaTitle(kind: string, name: string): string {
  return kind === "zip" ? `ZIP ${name}` : name;
}

export function areaLead(places: number, rated: number): string {
  const n = places.toLocaleString("en-US");
  return `${n} ${places === 1 ? "place" : "places"}. ${rated.toLocaleString("en-US")} rated.`;
}

export function violationShare(share: number): string {
  const pct = Math.round(share * 100);
  return pct < 1 ? "Cited in less than 1% of inspections" : `Cited in ${pct}% of inspections`;
}

export const FEEDS = {
  title: "Discover",
  lead: `What changed lately at places in ${COVERAGE}.`,
  seeAll: "See all",
  empty: "Nothing here right now.",
  navLabel: "Discover lists",
  mapAll: "the places in these lists",
  mapOne: "the places in this list",
  "recently-inspected": {
    title: "Recently inspected",
    short: "Inspected",
    about: "The newest inspections first.",
  },
  "recent-closures": {
    title: "Recent closures",
    short: "Closures",
    about: "Places the health department closed lately. The official record says if they have reopened.",
  },
  "biggest-improvements": {
    title: "Biggest improvements",
    short: "Improved",
    about: "Places whose Klybite rating went up the most since a year ago.",
  },
} as const;

/** The parts of Discover that aren't feeds. A shop's words also have to work without its number. */
export const DISCOVER = {
  streetLabel: "On this page",
  street: {
    closures: {
      name: "Closures",
      count: (counties: readonly string[]) => `in ${countyList(counties)} in the last 30 days`,
      plain: "Closed lately",
    },
    improved: { name: "Improved", count: "moved up to an A or B this past year", plain: "Better than a year ago" },
    inspected: { name: "Inspected", count: "places in the last 6 months", plain: "The newest inspections" },
    cities: { name: "Cities", count: "to look through", plain: "Look by city" },
  },
  story: {
    title: "The big picture",
    signs: (county: string) => `If ${county} had 100 rated places`,
    signsAbout: (rated: number) =>
      `There are really ${rated.toLocaleString("en-US")}. Shrink them down to 100, and this is how many would have each letter.`,
    finds: "What inspectors mark most",
    findsAbout: (routine: number) =>
      `The most common problems at ${routine.toLocaleString("en-US")} routine inspections in the last 2 years. Each one is the rule that wasn't met, in the health department's own words.`,
    more: (county: string) => `More about ${county}`,
    letters: "How the letters work",
  },
  chains: "Big chains",
  chainsAbout: (county: string) =>
    `The names you see everywhere, and how their ${county} locations rate. Gray has no rating yet and isn't counted. Grouped by name, so they may not be one business.`,
  cities: "Around town",
  citiesAbout: "How each city's places rate. Gray has no rating yet and isn't counted. Pick a city to see its map and top rated places.",
  moreCities: "More cities",
} as const;

/** "9 in every 100 inspections". A share that would round to none says so. */
export function inEvery100(share: number): string {
  const n = Math.round(share * 100);
  return n < 1 ? "Fewer than 1 in every 100 inspections" : `${n} in every 100 inspections`;
}

/** "Under 1%" and "Over 99%" keep rounding from turning some into none or all. */
export function chainShare(a: number, rated: number, who = ""): string {
  const share = (a / rated) * 100;
  const have = `${who && `of ${who} `}have an A`;
  if (a > 0 && share < 1) return `Under 1% ${have}`;
  if (a < rated && share > 99) return `Over 99% ${have}`;
  return `${Math.round(share)}% ${have}`;
}

export const locationsCount = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "location" : "locations"}`;
export const placesCount = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "place" : "places"}`;

export function inspectedOn(date: string | null | undefined): string | null {
  const d = formatDate(date);
  return d ? `Inspected ${d}` : null;
}

export function closedOnLine(date: string | null | undefined): string | null {
  const d = formatDate(date);
  return d ? `Closed ${d}` : null;
}

/** Where an improved place stood a year ago. */
export function upFrom(tier: string, asOf: string): string {
  const month = formatMonth(asOf);
  const from = ["A", "B", "C", "D"].includes(tier) ? `a ${tier}` : "no rating";
  return month ? `Up from ${from} in ${month}` : `Up from ${from}`;
}

/** Names the counties it covers, since not every county publishes closures. */
export function closuresCount(n: number, counties: readonly string[]): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "closure" : "closures"} in ${countyList(counties)} in the last 30 days.`;
}

export function improvedCount(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "place" : "places"} moved up to an A or B in the last 12 months.`;
}

export const PAGER = { label: "Pages", prev: "Previous", next: "Next", first: "Go to the first page" } as const;

// About (S10). The method lines follow documentation/methodology.md. Change both together.
export const ABOUT = {
  title: "About Klybite",
  lead: `A free, open food safety rating for restaurants, built from the health departments' own inspection records. We're starting with ${COVERAGE}.`,
  notOfficial:
    "Klybite isn't a health department. When a county gives a place its own rating, we show it next to ours. Every place links to the official record.",
  letters: {
    title: "What the letters mean",
    tableLabel: "Klybite rating by average red points",
    ratingHead: "Rating",
    wordsHead: "In short",
    pointsHead: "Average red points",
    cutoffs: [
      { tier: "A", points: "0 to 5" },
      { tier: "B", points: "Over 5, up to 15" },
      { tier: "C", points: "Over 15, up to 35" },
      { tier: "D", points: "Over 35" },
    ],
  },
  how: {
    title: "How the Klybite rating works",
    lead: "Take a place's newest routine inspections, average the red points, and that's the letter.",
    parts: [
      {
        title: "Red points",
        body: "Inspectors give red points for the problems most likely to make someone sick. Fewer is better. Blue points are for smaller problems. They show on each place's page but don't change the letter.",
      },
      {
        title: "Only the last 2 years",
        body: "Routine inspections from the last 2 years count. Two on the same day count once, by the worse one. Follow-ups and complaint visits don't go into the average.",
      },
      {
        title: "The newest few",
        body: "High risk kitchens, like ones that cook from scratch, are rated on their newest 4. Simpler places are rated on 2. If the county doesn't say which it is, we use 3.",
      },
    ],
    /** The rules on top of the average. The home page shows these under the letters. */
    rules: [
      {
        title: "Closed lately means a D",
        body: "A place the health department closed in the last 90 days gets a D. Not every county publishes closures.",
      },
      {
        title: "Repeat follow-ups stop at a C",
        body: "A place that needed 2 or more follow-up inspections within 90 days can't rate above a C.",
      },
      {
        title: "Too few to say",
        body: "With fewer than 2 routine inspections in the last 2 years, a place gets no letter yet. That doesn't mean the place is new.",
      },
      {
        title: "Failed, but no points",
        body: "Sometimes a place fails a recent inspection and we can't get the points from it. It gets no letter, because an average without that visit would look too good.",
      },
    ],
    method: "Rating method",
  },
  limits: {
    title: "What a letter can't tell you",
    parts: [
      {
        title: "How it is today",
        body: "A letter sums up past inspections. It can't say what a kitchen is like right now.",
      },
      {
        title: "How two counties compare",
        body: "Some counties look harder than others, so compare places within one county.",
      },
      {
        title: "The official result",
        body: "That comes from the health department. We show it next to our letter when the county publishes one, and the official record is the one that counts.",
      },
    ],
  },
  strictness: {
    title: "How each county inspects",
    intro: "Across routine inspections in the last 2 years.",
    unknown: "Not known",
    inspections: "Routine inspections",
    violations: "Violations per inspection",
    critical: "Critical violations per inspection",
    red: "Red points per inspection",
    zeroRed: "Inspections with no red points",
  },
  sources: {
    title: "Where the data comes from",
    intro: "Inspection records come only from public government sources.",
    newest: "Last updated",
    checked: "Last checked",
    behind: "This source is behind. Some recent inspections may be missing.",
    failed: "Couldn't load the sources right now. Try again in a moment.",
  },
  /** Only what's true of every county. Some sites never say if reuse is fine, so this can't claim they all allow it. */
  respect: {
    title: "Respecting each county's rules",
    parts: [
      {
        title: "What we use",
        body: "Records that health departments put online for anyone to see. We read each site's rules before we add a county.",
      },
      {
        title: "What we leave out",
        body: "If a site's rules clearly don't allow this, or it turns our program away, we don't look for a way around it. We don't show, process or keep that county's records.",
      },
      {
        title: "When the rules aren't clear",
        body: "Some sites don't say, or it's hard to tell if their rules cover us. Then we load the records slowly to go easy on the site. If a health department asks us to stop, we stop.",
      },
      {
        title: "Why a county is missing",
        body: "It may not put inspections online, its rules may not allow it, or we just haven't gotten to it yet.",
      },
    ],
  },
  device: {
    title: "On this device",
    none: "Klybite hasn't saved a maps app on this device.",
    forget: "Forget my maps app",
    forgotten: "Done. Klybite will ask which maps app to use next time.",
    searches: "Your last few searches are saved on this device so you can run them again.",
    noSearches: "Klybite hasn't saved any searches on this device.",
    location: "If you share your location, it stays on this device.",
  },
  open: {
    title: "Free to use",
    body: "Klybite is free and has no ads. How a letter is worked out is on this page, with no hidden weights. If something looks wrong on a place, use Report a problem on its page.",
  },
} as const;

/** "Klybite covers King County and Snohomish County so far." Null when we don't know. */
export function coversLine(counties: readonly string[]): string | null {
  return counties.length > 0 ? `Klybite covers ${listFormat.format(counties)} so far.` : null;
}

export function ownRating(county: string): string {
  return `${county}'s own rating`;
}

export function ownRatingIntro(county: string): string {
  return `${county} posts its own rating at each place. Klybite shows it exactly as published. The two can differ because each is worked out its own way. Klybite uses the last 2 years and one scale for every kind of kitchen.`;
}

export function howCountyRates(county: string): string {
  return `How ${county} rates places`;
}

export const REPORT = {
  title: "Report a problem",
  lead: "Where to go depends on what's wrong.",
  county: {
    body: "Inspection results come straight from the county's health department. Klybite shows them exactly as published and can't change them. If a result looks wrong, or you got sick or saw something unsafe here, tell the county.",
  },
  klybite: {
    title: "Something wrong on Klybite",
    body: "Like a pin in the wrong spot, the wrong chain or a page that doesn't work. Send an email and we'll look into it.",
    email: "Send an email",
  },
} as const;

/** The name King County publishes, so people can find the place on the county's site. */
export function listedAs(officialName: string, county: string): string {
  return `${county} lists this place as ${officialName}. Search for that name on their site.`;
}

export function contactCounty(county: string): string {
  return `Contact ${county}`;
}

export function searchCounty(county: string): string {
  return `Search ${county}'s records`;
}

/** Prefilled subject for an email about one place. */
export function reportSubject(name: string, id: string): string {
  return `Problem on ${name} (${id})`;
}

export function mapsAppLine(app: "apple" | "google"): string {
  return `Directions open in ${DIRECTIONS[app]} on this device.`;
}

export const ACTIONS = {
  directions: "Directions",
  openIn: "Open in",
  moreMaps: "More map apps",
  cancel: "Cancel",
  share: "Share",
  copied: "Link copied",
  official: "Official record",
  report: "Report a problem",
} as const;

/** The place page's parts, in order. */
export const PLACE = {
  found: "What inspectors found",
  ownWords: "In the health department's own words.",
  overTime: "Rating over time",
  nearby: "Nearby",
  /** For a place with no spot on the map, so nothing is really nearby. */
  more: "More places",
  source: "Where this comes from",
  tooFewNearby: "Not enough rated places nearby to compare.",
  noInspections: "No inspections on record.",
  noViolations: "No violations recorded.",
  older: "Show older inspections",
  howRated: "How Klybite rates places",
} as const;

/** "73 inspections on record since 2006." Null when there are none. */
export function recordCount(inspections: number, first: string | null | undefined): string | null {
  if (inspections === 0) return null;
  const year = yearOf(first);
  const n = inspections.toLocaleString("en-US");
  return `${n} ${inspections === 1 ? "inspection" : "inspections"} on record${year ? ` since ${year}` : ""}.`;
}

/** Compares the average the letter comes from with the same average a year ago, like the method does. */
const YEAR_CHANGE: Record<Exclude<TrendDirection, "not_enough_data">, string> = {
  improving: "Fewer red points on average than a year ago.",
  steady: "Red points are about the same as a year ago.",
  declining: "More red points on average than a year ago.",
};

export function yearChange(direction: string | null | undefined): string | null {
  return direction && direction in YEAR_CHANGE ? YEAR_CHANGE[direction as keyof typeof YEAR_CHANGE] : null;
}

/** "37 of the 53 rated places within 0.3 mi have an A." For spots with enough rated places to compare. */
export function nearbyLine(rated: number, a: number, within: string): string {
  const n = a === 0 ? "None" : a === rated ? "All" : a.toLocaleString("en-US");
  return `${n} of the ${rated.toLocaleString("en-US")} rated places within ${within} ${a === 1 ? "has" : "have"} an A.`;
}

export function allInZip(places: number | null, zip: string): string {
  if (places === null) return `All places in ZIP ${zip}`;
  return places === 1 ? `1 place in ZIP ${zip}` : `All ${places.toLocaleString("en-US")} places in ZIP ${zip}`;
}

export function allInCity(city: string): string {
  return `All places in ${city}`;
}

export function allInChain(locations: number, chain: string): string {
  return `All ${locations.toLocaleString("en-US")} ${chain} locations`;
}

export function chainRank(rank: number, rated: number): string {
  return `This one ranks ${rank} of ${rated}`;
}

export const MAP = {
  title: `Map of food safety ratings in ${COVERAGE}`,
  loading: "Loading places",
  failed: "The map couldn't load. Check your connection and try again.",
  retry: "Try again",
  close: "Close",
  selected: "Selected place",
  details: "See full details",
  missing: "Details for this place aren't available right now.",
  showMore: "Show more",
  /** Short credit on the map. The full source list is on the About page. */
  credit: "Inspections: county health departments",
  summary: "Places in view",
  letters: "Klybite rating",
  pickLetter: "Pick a letter to see only those places.",
  key: "Map key",
  keyTitle: "What the map shows",
  keyRing: "Several places close together. The ring shows their mix of ratings. A small ✕ on it means one of them was closed recently.",
  keyClosed: "The health department closed it in the last 90 days.",
  borders: "Show county borders",
  keyInProgress: "A county we're working on. Its places aren't on the map yet.",
} as const;

/** Inside a county we're working on, on two lines. */
export function countyInProgress(county: string): string {
  return `${county}\nIn progress`;
}

/** On the card for a ring, under its letters. */
export function closedRecently(n: number): string {
  return `${n.toLocaleString("en-US")} closed recently`;
}

/** The heading of the desktop map's panel. */
export function placesInView(n: number): string {
  if (n === 0) return "No places in view";
  return n === 1 ? "1 place in view" : `${n.toLocaleString("en-US")} places in view`;
}

/** `share` is out of the places with a letter, 0 to 1. */
export function shareWithA(share: number): string {
  return `${Math.round(share * 100)}% of the rated ones have an A.`;
}

/** Under the count when picked letters leave some places out. */
export function outOfInView(n: number): string {
  return `Out of ${n.toLocaleString("en-US")} in this part of the map.`;
}

/** Names the map beside a list, for screen readers. */
export function mapOf(what: string): string {
  return `Map of ${what}`;
}

/** The switch between map only, split and the full place page, on wide screens. */
export const VIEWS = {
  label: "Place view",
  map: "Map",
  split: "Split",
  page: "Full page",
} as const;

/** The place beside the map on wide screens. */
export const SPLIT = {
  label: "Place",
  toMap: "Back to the map",
  toResults: "Back to results",
  failed: "This place didn't load. Try again in a moment.",
} as const;

/** The phone place sheet's handle, for keyboards and screen readers. */
export const SHEET = {
  more: "Show more",
  less: "Show less",
  around: "Around this place",
} as const;

export const SIGN = { title: "Klybite rating" } as const;

export const HOME = {
  title: "Check a place before you eat",
  lede: `Restaurant health inspections made easy to read, starting with ${COVERAGE}.`,
  searchLabel: "Search for a place",
  searchPlaceholder: "Name, street or ZIP",
  search: "Search",
  explore: "Explore",
  openMap: "Open the map",
  windowNote: "A drawing with real places and ratings. Klybite signs don't hang in real windows.",
  pickSign: "See a real one",
  pause: "Pause",
  play: "Play",
  noSignTitle: "Back soon",
  noSign: "Ratings aren't loading right now. You can still search, or try again in a minute.",
  inspected: "Just inspected",
  closed: "Closed recently",
  mapTitle: "See what's near you",
  mapNote: "Find your street on the map, then tap a letter to see how the place got it.",
  lettersTitle: "What the letters mean",
  lettersNote:
    "Klybite averages the red points from a place's newest routine inspections in the last 2 years. Red points come from the problems most likely to make someone sick.",
  newRule: "Fewer than 2 routine inspections in 2 years",
} as const;

/** "Over 5, up to 15 red points", from the cutoffs in `ABOUT.how`. */
export function redPoints(cutoff: string): string {
  return `${cutoff} red points`;
}

export function placeCount(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "place" : "places"}`;
}

/** The link under the drawn window, for the place on the sign. */
export function seeWhy(name: string, tier: Tier): string {
  return `See why ${name} has ${tier === "A" ? "an" : "a"} ${tier}`;
}

export const EXPLORE = {
  restaurants: "Restaurants",
  bakeries: "Bakeries",
  markets: "Markets",
  recentlyInspected: "Recently inspected",
  recentClosures: "Recent closures",
  biggestImprovements: "Biggest improvements",
} as const;

export const FILTERS = {
  title: "Filters",
  open: "Filters",
  close: "Close",
  tier: "Klybite rating",
  official: "Official rating",
  type: "Type of place",
  county: "County",
  closed: "Closures",
  closedOption: "Closed recently",
  within: "Last inspected",
  any: "Any time",
  "6m": "In the last 6 months",
  "12m": "In the last 12 months",
  noOfficial: "No official rating",
  /** Filter labels for the two tiers that aren't a grade. Short, since they sit in a list of chips. */
  tierNew: "Too few inspections",
  tierUnrated: "Not rated",
} as const;

export function showPlaces(count: number): string {
  if (count === 0) return "No places to show";
  return count === 1 ? "Show 1 place" : `Show ${count.toLocaleString("en-US")} places`;
}

export function activeFilters(count: number): string {
  return count === 1 ? "Filters, 1 on" : `Filters, ${count} on`;
}

export const SEARCH = {
  title: "Search",
  label: "Search for a place",
  placeholder: "Name, street or ZIP",
  clear: "Clear search",
  recent: "Recent searches",
  recentPrivate: "Only kept on this device.",
  clearRecent: "Clear recent searches",
  clearShort: "Clear",
  waysIn: "Or start here",
  slow: "Still looking. This is taking longer than usual.",
  offline: "You're offline. Search works again once you're connected.",
  retry: "Try again",
  areas: "Areas",
  useLocation: "Use my location",
  locating: "Finding you",
  closest: "Closest first",
  bestMatch: "Best match first",
  locationPrivate: "Your location stays on your device.",
  locationFailed: "We couldn't get your location. Results are in best match order.",
  failed: "Search isn't working right now. Try again in a minute.",
  capped: "These are the 50 best matches. Add a street or ZIP to narrow it down.",
  searching: "Searching",
  showMap: "Map",
  showList: "List",
  thisArea: "Search this area",
} as const;

/** The heading over the results. */
export function resultsFor(query: string): string {
  return `Results for "${query}"`;
}

export const AREA_KINDS = {
  city: "City",
  neighborhood: "Neighborhood",
  cdp: "Community",
  zip: "ZIP code",
  county: "County",
} as const;

/** `capped` when the search stopped at its limit, so the number isn't how many there are. */
export function resultCount(count: number, capped = false): string {
  if (capped) return count < SEARCH_LIMIT ? `${count} of the first ${SEARCH_LIMIT} places` : `First ${SEARCH_LIMIT} places`;
  return count === 1 ? "1 place" : `${count.toLocaleString("en-US")} places`;
}

export const NAV = {
  label: "Main",
  home: "Home",
  search: "Search the map",
  map: "Map",
  discover: "Discover",
  about: "About",
} as const;

export function lastInspectedLine(date: string | null | undefined): string | null {
  const d = formatDate(date);
  return d ? `Last inspected ${d}` : null;
}

export function stackTitle(count: number): string {
  return `${count} places at this spot`;
}

/** A store whose counters each have their own permit and their own page. */
export const STORE = {
  about: "The health department inspects each one on its own, so each has its own rating.",
  more: "Show the rest",
  fewer: "Show fewer",
} as const;

/** "8 counters here" on a counter's page, over all of them. */
export const countersHere = (counters: string) => `${counters} here`;

/**
 * "7 with an A and 1 with a B", after how many counters a store has. The ring in words. A line never
 * breaks between "with" and the letter.
 */
export function storeMix(mix: Record<string, number>): string {
  const parts = Object.entries(mix).filter(([, n]) => n > 0);
  const words = ([t, n]: [string, number], count: string) =>
    isLetter(t as Tier) ? `${count} with\u00a0${t === "A" ? "an" : "a"}\u00a0${t}` : n && parts.length > 1 ? `${n} not rated yet` : "not rated yet";
  if (parts.length === 1) return words(parts[0]!, "all");
  return listFormat.format(parts.map((p) => words(p, String(p[1]))));
}

export const SEVERITY = {
  critical: "Critical",
  minor: "Minor",
} as const;

export function searchEmpty(query: string): string {
  return `Nothing found for "${query}". Try a street or a ZIP code.`;
}

/** A ZIP or a city matches no place's name, but there's a page for the area. */
export function searchAreaOnly(query: string): string {
  return `No place is called "${query}", but we have the area.`;
}

export function placesIn(area: string): string {
  return `See places in ${area}`;
}

/** "Data from King County and Snohomish County, updated Dec 14, 2026". */
export function attributionLine(updated: string | null | undefined, counties: readonly string[]): string {
  const date = formatDate(updated?.slice(0, 10));
  return `Data from ${countyList(counties)}${date ? `, updated ${date}` : ""}`;
}

/** One sentence that says what a badge or pin shows, for screen readers. */
export function ratingSentence(p: {
  name: string;
  tier: Tier;
  nativeLabel: string | null;
  nativeRank: number | null;
  recentlyClosed: boolean;
  lastInspection: string | null;
  now?: Date;
}): string {
  const parts = [`${p.name}.`];
  parts.push(isLetter(p.tier) ? `Klybite ${p.tier}.` : `${tierName(p.tier)} for a Klybite rating.`);
  const official = p.nativeLabel
    ? p.nativeRank
      ? `Officially ${p.nativeLabel}.`
      : `Official rating: ${p.nativeLabel}.`
    : null;
  if (official) parts.push(official);
  if (p.recentlyClosed) parts.push("Closed by the health department recently.");
  if (p.lastInspection && isAgeFlagged(p.lastInspection, p.now)) {
    parts.push(`${ageLong(p.lastInspection, p.now)}.`);
  }
  return parts.join(" ");
}
