import { EXPLORE } from "./copy";

/**
 * Ways in without a name to type, for home and search. Types open the map with that filter on.
 * There's no cuisine data, so there are no cuisines. Food trucks have no map location and there's
 * no list by type yet, so they're found through search for now.
 */
export const WAYS_IN = [
  { label: EXPLORE.recentClosures, href: "/discover/recent-closures" },
  { label: EXPLORE.biggestImprovements, href: "/discover/biggest-improvements" },
  { label: EXPLORE.recentlyInspected, href: "/discover/recently-inspected" },
  { label: EXPLORE.restaurants, href: "/map?type=restaurant" },
  { label: EXPLORE.bakeries, href: "/map?type=bakery" },
  { label: EXPLORE.markets, href: "/map?type=grocery&type=market" },
];
