// What the home page shows, worked out from the API. Every part can be missing on its own.
import type { Api } from "@/lib/api";
import { displayName } from "@/lib/format";
import { loadedCounties } from "@/lib/jurisdiction";
import { FEED_MAX, type FeedItem } from "@/lib/lists";
import { decodePins, type Pin } from "@/lib/pins";
import type { Feeds, Jurisdiction, Tier } from "@/lib/types";

/** The page never waits longer than this for the API. */
const PATIENCE = 4000;

const INSPECTED_ROWS = 6;
const CLOSED_ROWS = 5;

export type HomeData = {
  counties: Jurisdiction[];
  signs: FeedItem[];
  inspected: FeedItem[];
  closed: FeedItem[];
  picture: PicturePin[];
  /** Places on the map by letter. Null when the pins didn't load. */
  counts: Partial<Record<Tier, number>> | null;
};

/** Null when the work fails or takes too long, so the rest of the page can still show. */
async function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work, late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadHome(
  api: Pick<Api, "jurisdictions" | "feeds" | "pins">,
  now: Date = new Date(),
  patience = PATIENCE,
): Promise<HomeData> {
  const [counties, feeds, pins] = await Promise.all([
    within(patience, api.jurisdictions().then(loadedCounties)),
    within(patience, api.feeds(FEED_MAX).then((env) => env.data)),
    within(patience, api.pins().then(decodePins)),
  ]);
  return {
    counties: counties ?? [],
    signs: feeds ? pickSigns(feeds, now) : [],
    inspected: feeds ? justInspected(feeds, now) : [],
    closed: feeds ? feeds.recent_closures.filter((p) => hasHappened(p.closed_on, now)).slice(0, CLOSED_ROWS) : [],
    picture: pins ? picturePins(pins) : [],
    counts: pins && pins.length > 0 ? countTiers(pins) : null,
  };
}

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

/** Whether an inspection date has happened yet. A later one is a typo at the source. */
const hasHappened = (date: string | null, now: Date) => date !== null && date <= dayFormat.format(now);

function justInspected(feeds: Feeds, now: Date): FeedItem[] {
  const closedOn = new Map(feeds.recent_closures.map((p) => [p.id, p.closed_on]));
  return feeds.recently_inspected
    .filter((p) => hasHappened(p.last_inspection_date, now))
    .slice(0, INSPECTED_ROWS)
    .map((p) => (closedOn.has(p.id) ? { ...p, closed_on: closedOn.get(p.id) } : p));
}

/** Longer names don't fit over the shop. */
const NAME_MAX = 28;
/** Store numbers and company endings, which no shop paints over its door. */
const PAPERWORK = /#|\d{3}|\b(llc|inc|corp|dba)\b/i;
const HOUR = 36e5;

/**
 * The places on the big sign: one A, one B and one C, and a different set each hour. A place with a
 * D or a closure never gets put up there. Those belong in the lists, with their dates.
 */
export function pickSigns(feeds: Feeds, now: Date): FeedItem[] {
  const closed = new Set(feeds.recent_closures.map((p) => p.id));
  const byId = new Map<string, FeedItem>(
    [...feeds.recently_inspected, ...feeds.biggest_improvements].map((p) => [p.id, p]),
  );
  const fits = [...byId.values()].filter(
    (p) => !closed.has(p.id) && displayName(p).length <= NAME_MAX && hasHappened(p.last_inspection_date, now),
  );
  const hour = Math.floor(now.getTime() / HOUR);
  return (["A", "B", "C"] as const).flatMap((tier) => {
    const all = fits.filter((p) => p.klybite.tier === tier);
    const tidy = all.filter((p) => !PAPERWORK.test(displayName(p)));
    const pool = tidy.length > 0 ? tidy : all;
    return pool.length > 0 ? [pool[hour % pool.length]!] : [];
  });
}

function countTiers(pins: readonly Pin[]): Partial<Record<Tier, number>> {
  const out: Partial<Record<Tier, number>> = {};
  for (const { tier } of pins) out[tier] = (out[tier] ?? 0) + 1;
  return out;
}

/** What `public/home-map-landscape.webp` shows: its middle, and how many pixels wide a degree of longitude is. */
const PICTURE = { lng: -122.3355, lat: 47.6083, width: 1600, height: 1000, scale: 19216 };
/** Letters keep this far apart and this far from the edge, in the picture's own pixels. */
const APART = 104;
const EDGE = 40;

/** A letter on the still picture of the map. `x` and `y` are percentages of the picture. */
export type PicturePin = { id: string; tier: Tier; x: number; y: number };

const mercator = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;

/**
 * Real places at their real spots on the picture, thinned out so the letters don't touch. IDs are
 * random, so taking them in order favors no letter. Closures are left out, since a letter alone
 * wouldn't say it.
 */
export function picturePins(pins: readonly Pin[]): PicturePin[] {
  const kept: { x: number; y: number; pin: Pin }[] = [];
  const middle = mercator(PICTURE.lat);
  for (const pin of [...pins].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (pin.recentlyClosed || pin.tier === "UNRATED") continue;
    const x = PICTURE.width / 2 + (pin.lng - PICTURE.lng) * PICTURE.scale;
    const y = PICTURE.height / 2 - (mercator(pin.lat) - middle) * PICTURE.scale;
    if (x < EDGE || x > PICTURE.width - EDGE || y < EDGE || y > PICTURE.height - EDGE) continue;
    if (kept.some((k) => Math.hypot(k.x - x, k.y - y) < APART)) continue;
    kept.push({ x, y, pin });
  }
  const percent = (n: number, of: number) => Number(((n / of) * 100).toFixed(2));
  return kept.map(({ x, y, pin }) => ({
    id: pin.id,
    tier: pin.tier,
    x: percent(x, PICTURE.width),
    y: percent(y, PICTURE.height),
  }));
}
