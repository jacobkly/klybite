import type { Place } from "./types";

/** Which handoff to use. Null until the browser tells us. */
export type Platform = "ios" | "android" | "mac" | "desktop";
export type MapsApp = "apple" | "google";
export type MapsLinks = { google: string | null; apple: string | null };
export type MapsOption = { app: MapsApp; label: string; href: string };

export type DirectionsPlan =
  | { kind: "link"; app: MapsApp; href: string; newTab: boolean }
  | { kind: "sheet"; options: MapsOption[] }
  | { kind: "split"; primary: MapsOption; options: MapsOption[] };

const LABEL: Record<MapsApp, string> = { apple: "Apple Maps", google: "Google Maps" };

export function detectPlatform(userAgent: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/.test(userAgent)) return "ios";
  if (/Android/.test(userAgent)) return "android";
  // iPads ask for the desktop site and look like a Mac, except for the touch screen.
  if (/Macintosh/.test(userAgent)) return maxTouchPoints > 1 ? "ios" : "mac";
  return "desktop";
}

/** The map links for a place, or null when there's nowhere to send people. */
export function mapsLinks(place: Pick<Place, "location" | "links">): MapsLinks | null {
  if (!place.location) return null;
  const google = place.links.google_maps ?? null;
  const apple = place.links.apple_maps ?? null;
  return google || apple ? { google, apple } : null;
}

export function directionsPlan(
  platform: Platform | null,
  links: MapsLinks,
  remembered: MapsApp | null,
): DirectionsPlan {
  const options = (["apple", "google"] as const)
    .filter((app) => links[app])
    .map((app) => ({ app, label: LABEL[app], href: links[app]! }));
  const pick = (app: MapsApp) => options.find((o) => o.app === app) ?? options[0]!;
  const newTab = platform !== "ios" && platform !== "android";
  const link = (o: MapsOption): DirectionsPlan => ({ kind: "link", app: o.app, href: o.href, newTab });

  if (options.length === 1) return link(options[0]!);
  if (platform === "ios") {
    return remembered ? link(pick(remembered)) : { kind: "sheet", options };
  }
  if (platform === "mac") return { kind: "split", primary: pick("google"), options };
  return link(pick("google"));
}

export const MAPS_APP_KEY = "klybite:maps-app";

/** The maps app this device picked before. Storage can be blocked, so never throw. */
export function readMapsApp(storage: Storage | undefined): MapsApp | null {
  try {
    const value = storage?.getItem(MAPS_APP_KEY);
    return value === "apple" || value === "google" ? value : null;
  } catch {
    return null;
  }
}

export function saveMapsApp(storage: Storage | undefined, app: MapsApp): void {
  try {
    storage?.setItem(MAPS_APP_KEY, app);
  } catch {
    // Private mode or blocked storage. The sheet just shows again next time.
  }
}

export function forgetMapsApp(storage: Storage | undefined): void {
  try {
    storage?.removeItem(MAPS_APP_KEY);
  } catch {
    // Nothing to forget.
  }
}
