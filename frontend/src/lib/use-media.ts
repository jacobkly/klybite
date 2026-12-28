"use client";

import { useCallback, useSyncExternalStore } from "react";

/** The CSS breakpoints, for code that has to know them. Keep in step with the stylesheets. */
export const PHONE = "(max-width: 47.99rem)";
export const TABLET = "(min-width: 48rem)";
export const DESKTOP = "(min-width: 64rem)";
/** Wide enough to put a place beside the map: a 1080p screen, even at 125% scaling. */
export const WIDE = "(min-width: 96rem)";

/** Room to leave the map key open without hiding much of the map. */
export const ROOMY = "(min-width: 80rem) and (min-height: 48rem)";

/** Whether a media query matches, kept up to date. Always false on the server. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}
