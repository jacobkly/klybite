// What the home page shows, worked out from the API. Every part can be missing on its own.
import type { Api } from "@/lib/api";
import { displayName, hasHappened } from "@/lib/format";
import { loadedCounties } from "@/lib/jurisdiction";
import { FEED_MAX, type FeedItem } from "@/lib/lists";
import { decodePins, type Pin } from "@/lib/pins";
import type { Feeds, Jurisdiction, Tier } from "@/lib/types";
import { PATIENCE, within } from "@/lib/within";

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

export async function loadHome(
  api: Pick<Api, "jurisdictions" | "feeds" | "pins" | "placeSummary">,
  now: Date = new Date(),
  patience = PATIENCE,
): Promise<HomeData> {
  const [counties, feeds, pins] = await Promise.all([
    within(patience, api.jurisdictions().then(loadedCounties)),
    within(patience, api.feeds(FEED_MAX).then((env) => env.data)),
    within(patience, api.pins().then(decodePins)),
  ]);
  const signs = feeds ? pickSigns(feeds, now) : [];
  return {
    counties: counties ?? [],
    signs: pins ? await fillSigns(api, signs, pins, now, patience) : signs,
    inspected: feeds ? justInspected(feeds, now) : [],
    closed: feeds ? feeds.recent_closures.filter((p) => hasHappened(p.closed_on, now)).slice(0, CLOSED_ROWS) : [],
    picture: pins ? picturePins(pins) : [],
    counts: pins && pins.length > 0 ? countTiers(pins) : null,
  };
}

function justInspected(feeds: Feeds, now: Date): FeedItem[] {
  const closedOn = new Map(feeds.recent_closures.map((p) => [p.id, p.closed_on]));
  return feeds.recently_inspected
    .filter((p) => hasHappened(p.last_inspection_date, now))
    .slice(0, INSPECTED_ROWS)
    .map((p) => {
      if (p.counters.length > 1) return { ...p, closed_counters: p.counters.map((c) => c.id).filter((id) => closedOn.has(id)) };
      return closedOn.has(p.id) ? { ...p, closed_on: closedOn.get(p.id) } : p;
    });
}

/** Longer names don't fit over the shop. */
const NAME_MAX = 28;
/** Store numbers and company endings, which no shop paints over its door. */
const PAPERWORK = /#|\d{3}|\b(llc|inc|corp|dba)\b/i;
const HOUR = 36e5;
const LETTERS = ["A", "B", "C", "D"] as const;
/** How many places to look up for a letter the feeds don't have. */
const TRIES = 8;

const hourOf = (now: Date) => Math.floor(now.getTime() / HOUR);
const fits = (p: FeedItem, now: Date) =>
  p.permits < 2 &&
  displayName(p).length <= NAME_MAX &&
  hasHappened(p.last_inspection_date, now) &&
  (!p.closed_on || hasHappened(p.closed_on, now));
const isTidy = (p: FeedItem) => !PAPERWORK.test(displayName(p));

/**
 * The places on the big sign: one of each letter, and a different set each hour. A place closed
 * lately has a D, so it can only be the D. A store has no letter of its own and is left out.
 */
export function pickSigns(feeds: Feeds, now: Date): FeedItem[] {
  const closed = new Set(feeds.recent_closures.map((p) => p.id));
  const byId = new Map<string, FeedItem>(
    [...feeds.recently_inspected, ...feeds.biggest_improvements, ...feeds.recent_closures].map((p) => [p.id, p]),
  );
  const usable = [...byId.values()].filter((p) => (p.klybite.tier === "D" || !closed.has(p.id)) && fits(p, now));
  return LETTERS.flatMap((tier) => {
    const all = usable.filter((p) => p.klybite.tier === tier);
    const tidy = all.filter(isTidy);
    const pool = tidy.length > 0 ? tidy : all;
    return pool.length > 0 ? [pool[hourOf(now) % pool.length]!] : [];
  });
}

/** The newest inspections often hold no C or D. Then a place on the map with that letter goes up. */
async function fillSigns(
  api: Pick<Api, "placeSummary">,
  signs: FeedItem[],
  pins: readonly Pin[],
  now: Date,
  patience: number,
): Promise<FeedItem[]> {
  const all = await Promise.all(
    LETTERS.map(async (tier) => {
      const have = signs.find((p) => p.klybite.tier === tier);
      if (have) return have;
      const pool = pins.filter((p) => p.tier === tier && !p.recentlyClosed);
      const start = hourOf(now) * TRIES;
      const ids = Array.from({ length: Math.min(TRIES, pool.length) }, (_, i) => pool[(start + i) % pool.length]!.id);
      const found = await Promise.all(ids.map((id) => within(patience, api.placeSummary(id).then((env) => env.data))));
      return found.find((p) => p && p.klybite.tier === tier && fits(p, now) && isTidy(p)) ?? null;
    }),
  );
  return all.filter((p) => p !== null);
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
