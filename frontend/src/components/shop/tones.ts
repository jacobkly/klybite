import type { Tier } from "@/lib/types";

/** An awning's color: a rating's, ink for closures, or blue and gray for anything that isn't a rating. */
export type ShopTone = "A" | "B" | "C" | "D" | "NEW" | "ink" | "blue";

/** The letter most places have, for the awning over a chain or a city. Gray when none has one. */
export function commonTone(counts: Partial<Record<Tier, number>>): ShopTone {
  let best: ShopTone = "NEW";
  let most = 0;
  for (const tier of ["A", "B", "C", "D"] as const) {
    const n = counts[tier] ?? 0;
    if (n > most) [best, most] = [tier, n];
  }
  return best;
}
