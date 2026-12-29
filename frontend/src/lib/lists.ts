// Data for the list pages: chains, areas and feeds.
import { ApiError, type Api } from "./api";
import { closedOnLine, closuresCount, improvedCount, inspectedOn, upFrom } from "./copy";
import { hasHappened } from "./format";
import type { MaybeStore } from "./stores";
import type { AreaKind, AreaStats, Chain, ChainPlace, Feeds } from "./types";

type SearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Reads a 1-based page number. Anything else is page 1. */
function pageParam(v: string | string[] | undefined): number {
  const raw = first(v);
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const n = Number(raw);
  return n >= 1 ? n : 1;
}

/** The rows a page holds and its neighbours, or null when the page has nothing. */
export function pageRange(
  page: number,
  size: number,
  total: number,
): { from: number; to: number; prev: number | null; next: number | null } | null {
  const from = (page - 1) * size + 1;
  if (total <= 0 || from > total) return null;
  const to = Math.min(page * size, total);
  return { from, to, prev: page > 1 ? page - 1 : null, next: to < total ? page + 1 : null };
}

// Areas (S8)

const AREA_KIND_LIST: AreaKind[] = ["city", "zip", "neighborhood", "cdp", "county"];

export function isAreaKind(kind: string): kind is AreaKind {
  return AREA_KIND_LIST.includes(kind as AreaKind);
}

export type AreaBundle = { area: AreaStats; attribution: string };

/** Loads an area's stats. Null when the API doesn't know it. */
export async function loadArea(api: Api, kind: AreaKind, key: string): Promise<AreaBundle | null> {
  try {
    const env = await api.area(kind, key);
    return { area: env.data, attribution: env.meta.attribution };
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 422)) return null;
    throw err;
  }
}

// Feeds (S9)

export const FEED_SLUGS = ["recently-inspected", "recent-closures", "biggest-improvements"] as const;
export type FeedSlug = (typeof FEED_SLUGS)[number];

export function isFeedSlug(slug: string): slug is FeedSlug {
  return FEED_SLUGS.includes(slug as FeedSlug);
}

/** The API caps a feed at 20. Discover shows the first few of each. */
export const FEED_MAX = 20;
export const FEED_PREVIEW = 5;

export type FeedItem = MaybeStore & {
  closed_on?: string | null;
  /** The counters of a store that are closed. */
  closed_counters?: readonly string[];
  was?: { tier: string; as_of: string } | null;
};

export type FeedsBundle = { feeds: Feeds; attribution: string };

/** The feeds, without visits dated in the future. Those are typos at the source. */
export async function loadFeeds(api: Pick<Api, "feeds">, limit?: number, now = new Date()): Promise<FeedsBundle> {
  const { data, meta } = await api.feeds(limit);
  const feeds = {
    ...data,
    recently_inspected: data.recently_inspected.filter((p) => hasHappened(p.last_inspection_date, now)),
    recent_closures: data.recent_closures.filter((p) => hasHappened(p.closed_on, now)),
  };
  return { feeds, attribution: meta.attribution };
}

export function feedItems(feeds: Feeds, slug: FeedSlug): FeedItem[] {
  if (slug === "recently-inspected") return feeds.recently_inspected;
  if (slug === "recent-closures") return feeds.recent_closures;
  return feeds.biggest_improvements;
}

/** The one fact that put a place in a feed, for its row. */
export function feedNote(slug: FeedSlug, item: FeedItem): string | null {
  if (slug === "recently-inspected") return inspectedOn(item.last_inspection_date);
  if (slug === "recent-closures") return closedOnLine(item.closed_on);
  return item.was ? upFrom(item.was.tier, item.was.as_of) : null;
}

/** The count that goes with a feed, when it has one. */
export function feedCount(slug: FeedSlug, feeds: Feeds): string | null {
  if (slug === "recent-closures") {
    // Null when a county here doesn't publish closures, since a count would miss some.
    const closures = feeds.counts.closures_30d;
    return closures === null ? null : closuresCount(closures);
  }
  if (slug === "biggest-improvements") return improvedCount(feeds.counts.improved_to_a_or_b_12m);
  return null;
}

// Chains (S7)

export const CHAIN_PAGE_SIZE = 100;
export const CHAIN_SORTS = ["best", "worst", "name"] as const;
export type ChainSort = (typeof CHAIN_SORTS)[number];
/** `county` is a county's slug. Null lets the API pick the county with the most locations. */
export type ChainQuery = { sort: ChainSort; page: number; county: string | null };

/** Reads `?sort=`, `?page=` and `?county=` from the chain page. Odd values fall back to page 1, best first. */
export function chainQuery(params: SearchParams): ChainQuery {
  const sort = first(params.sort);
  return {
    sort: CHAIN_SORTS.includes(sort as ChainSort) ? (sort as ChainSort) : "best",
    page: pageParam(params.page),
    county: first(params.county) || null,
  };
}

export function chainHref(id: string, q: ChainQuery): string {
  const params = new URLSearchParams();
  if (q.county) params.set("county", q.county);
  if (q.sort !== "best") params.set("sort", q.sort);
  if (q.page > 1) params.set("page", String(q.page));
  const qs = params.toString();
  return qs ? `/chains/${id}?${qs}` : `/chains/${id}`;
}

export type ChainBundle = {
  chain: Chain;
  /** Null when the list failed to load. The summary still shows. */
  places: ChainPlace[] | null;
  total: number;
  attribution: string;
};

/** Loads a chain and one page of its locations. Null for a 404. */
export async function loadChain(api: Api, id: string, q: ChainQuery): Promise<ChainBundle | null> {
  const [chain, places] = await Promise.allSettled([
    api.chain(id, q.county),
    api.chainPlaces(id, {
      jurisdiction: q.county,
      sort: q.sort === "best" ? undefined : q.sort,
      limit: CHAIN_PAGE_SIZE,
      offset: q.page > 1 ? (q.page - 1) * CHAIN_PAGE_SIZE : undefined,
    }),
  ]);
  if (chain.status === "rejected") {
    if (chain.reason instanceof ApiError && chain.reason.status === 404) return null;
    throw chain.reason;
  }
  const list = places.status === "fulfilled" ? places.value : null;
  return {
    chain: chain.value.data,
    places: list?.data ?? null,
    total: list?.total ?? chain.value.data.locations,
    attribution: chain.value.meta.attribution,
  };
}
