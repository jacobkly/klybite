// Stores. Health departments often give each counter in a store its own permit, so the API sends
// one place with its counters inside. Every counter keeps its own page and its own letter.
import { displayName, seatingLabel, typeLabel } from "./format";
import type { Counter, PlaceSummary, StoreSummary } from "./types";

/** Only lists carry the counters. Feeds about one permit, like closures, just say which one it is. */
export type MaybeStore = PlaceSummary & { counters?: Counter[] };

export function isStore<P extends MaybeStore>(place: P): place is P & StoreSummary {
  return (place.counters?.length ?? 0) > 1;
}

/** Each permit as a place of its own: a store's counters, or just the place. */
export function permitsOf<P extends MaybeStore>(place: P): P[] {
  if (!isStore(place)) return [place];
  return place.counters.map((c) =>
    c.id === place.id
      ? place
      : {
          ...place,
          id: c.id,
          counter: c.name,
          type: c.type,
          klybite: c.klybite,
          native: c.native,
          last_inspection_date: c.last_inspection_date,
          // The list doesn't say when each counter's records start
          first_inspection_date: null,
        },
  );
}

/** "Deli", or the kind of permit when the county didn't name it. */
export function counterLabel(c: Pick<Counter, "name" | "type" | "seating">): string {
  return c.name ?? [typeLabel(c.type), seatingLabel(c.seating)].filter(Boolean).join(", ");
}

type Which = Pick<PlaceSummary, "id" | "name" | "display_name" | "type" | "permits" | "counter"> & { counters?: Counter[] };

/** Which counter of its store a place is. Null for a place with one permit. */
export function counterOf(place: Which): string | null {
  if (place.permits < 2) return null;
  const own = place.counters?.find((c) => c.id === place.id);
  return place.counter ?? (own ? counterLabel(own) : typeLabel(place.type)) ?? null;
}

/** "Safeway #458 (Deli)", for a title or a sentence that has to say which one. */
export function fullName(place: Which): string {
  const counter = counterOf(place);
  return counter ? `${displayName(place)} (${counter})` : displayName(place);
}

const SHOPS = new Set(["grocery", "market", "bakery"]);

/**
 * What to call the permits of a store. A stadium has kitchens, a supermarket has counters. With only
 * some of them on screen, `all` still picks the word.
 */
export function countersCount(counters: readonly Pick<Counter, "type">[], all = counters): string {
  const trucks = all.every((c) => c.type === "food_truck");
  const word = trucks ? "food trucks" : all.some((c) => SHOPS.has(c.type ?? "")) ? "counters" : "kitchens";
  return `${counters.length} ${word}`;
}
