// The share page (S12) and the link previews for any place: Open Graph tags and the social image.
import type { Metadata } from "next";
import { ApiError, type Api } from "./api";
import { SITE_URL } from "./config";
import { SEO, inState, lastInspectedLine, officialLine, tierName } from "./copy";
import { displayName, typeLabel } from "./format";
import { placeDescription, ratingFromPlace } from "./place";
import { fullName } from "./stores";
import type { Place, Tier } from "./types";

/** The size every link preview expects. */
export const OG_SIZE = { width: 1200, height: 630 } as const;

export function shareUrl(id: string): string {
  return `${SITE_URL}/r/${id}`;
}

export function shareImagePath(id: string): string {
  return `/r/${id}/og.png`;
}

/** Just the place. The share page is meant to be light, so it skips the side blocks. */
export async function loadShare(api: Api, id: string): Promise<{ place: Place; attribution: string } | null> {
  try {
    const env = await api.place(id);
    return { place: env.data, attribution: env.meta.attribution };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Title, description and link preview for a place. Both pages point search engines at the
 * place page, and only the place page is indexed. The share page is a summary of it.
 */
export function placeMetadata(place: Place, page: "place" | "share"): Metadata {
  const title = fullName(place);
  const description = placeDescription(ratingFromPlace(place));
  const { city } = place.address;
  const where = inState(city ?? place.jurisdiction.short_name, place.jurisdiction.name);
  const images = [{ url: shareImagePath(place.id), ...OG_SIZE, alt: `${title}. ${description}` }];
  return {
    // The search result says what the page is. The link preview keeps just the name, next to its picture.
    title: page === "place" ? SEO.place(title, city) : title,
    description: page === "place" ? `${SEO.placeAbout(title, where)} ${description}` : description,
    alternates: { canonical: `/p/${place.id}` },
    ...(page === "share" && { robots: { index: false, follow: true } }),
    openGraph: {
      type: "website",
      siteName: "Klybite",
      locale: "en_US",
      url: page === "share" ? `/r/${place.id}` : `/p/${place.id}`,
      title,
      description,
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export type ShareCard = {
  name: string;
  where: string | null;
  county: string;
  tier: Tier;
  tierLine: string;
  official: string | null;
  last: string | null;
  closed: boolean;
  unlisted: boolean;
};

/** What the social image shows, in the same order as the page: closure, who, Klybite, official. */
export function shareCard(place: Place): ShareCard {
  const r = ratingFromPlace(place);
  const where = [place.counter ?? typeLabel(place.type), place.address.city].filter(Boolean).join(" · ");
  return {
    name: displayName(place),
    where: where || null,
    county: r.county,
    tier: r.tier,
    tierLine: tierName(r.tier),
    official: officialLine(r.nativeLabel, r.nativeRank, r.county),
    last: lastInspectedLine(r.lastInspection),
    closed: r.recentlyClosed,
    unlisted: r.unlisted,
  };
}
