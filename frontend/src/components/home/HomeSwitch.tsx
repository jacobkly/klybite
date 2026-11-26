"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { DesktopMap } from "./DesktopMap";

/** Matches the 64rem breakpoint in home.module.css. */
const DESKTOP = "(min-width: 64rem)";

/**
 * Phones and tablets get the search-first home. A desktop gets the live map instead (S1).
 * The server always sends the phone home, so `/` stays a static page, and CSS hides it on a
 * desktop until this swaps the map in.
 */
export function HomeSwitch({ children }: { children: ReactNode }) {
  const desktop = useSyncExternalStore(subscribe, isDesktop, () => false);
  return desktop ? <DesktopMap /> : children;
}

function subscribe(onChange: () => void) {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isDesktop() {
  return window.matchMedia(DESKTOP).matches;
}
