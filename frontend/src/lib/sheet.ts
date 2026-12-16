/**
 * Snap points for the phone place sheet. Positions are the sheet's top edge in px,
 * measured from the top of the map frame, so a bigger number means a lower sheet.
 */

export type Detent = "peek" | "half" | "full";
export type Stop = Detent | "closed";

/** The sheet covers 70% of the map when it opens, so Directions shows without scrolling. */
export const HALF = 0.7;
/** How much of the sheet stays on screen when it's tucked down. */
export const PEEK = 120;
/** Faster than this (px per ms) counts as a flick, which moves one stop. */
export const FLICK = 0.5;

const ORDER: Stop[] = ["full", "half", "peek", "closed"];

export function detentTop(stop: Stop, frameHeight: number): number {
  switch (stop) {
    case "full":
      return 0;
    case "half":
      return Math.round(frameHeight * (1 - HALF));
    case "peek":
      return Math.max(0, frameHeight - PEEK);
    case "closed":
      return frameHeight;
  }
}

/** Where the sheet should come to rest after a drag ends at `top` with this velocity. */
export function settle(top: number, velocity: number, frameHeight: number): Stop {
  const stops = ORDER.map((s) => ({ s, y: detentTop(s, frameHeight) }));

  if (velocity <= -FLICK) {
    const above = stops.filter((x) => x.y < top);
    return above.length ? above[above.length - 1].s : "full";
  }
  if (velocity >= FLICK) {
    const below = stops.find((x) => x.y > top);
    return below ? below.s : "closed";
  }

  let best = stops[0];
  for (const x of stops) if (Math.abs(x.y - top) < Math.abs(best.y - top)) best = x;
  return best.s;
}

/**
 * The vertical offset to pass to MapLibre's easeTo so the pin lands in the middle
 * of the map still showing above the sheet. `covered` is how much of the top is under
 * the search bar and the map credit.
 */
export function pinOffset(frameHeight: number, sheetTop: number, covered = 0): number {
  return (Math.min(covered, sheetTop) + sheetTop) / 2 - frameHeight / 2;
}
