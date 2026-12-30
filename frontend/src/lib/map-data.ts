// Turns the pin snapshot into what the map draws. Pure, so it runs in tests without a map.
import type { Pin } from "./pins";
import type { Tier } from "./types";

type Point = { type: "Point"; coordinates: [number, number] };
type Feature<P> = { type: "Feature"; geometry: Point; properties: P };
type Collection<P> = { type: "FeatureCollection"; features: Feature<P>[] };

/** What a ring counts. Places with no letter, NEW and UNRATED, share the last one. */
export const MIX_KEYS = ["A", "B", "C", "D", "NEW"] as const;
export type Mix = Record<(typeof MIX_KEYS)[number], number>;

const mixKey = (tier: Tier): keyof Mix => (tier === "UNRATED" ? "NEW" : tier);

/** How many places have each letter. */
export function mixOf(places: readonly { tier: Tier }[]): Mix {
  const mix: Mix = { A: 0, B: 0, C: 0, D: 0, NEW: 0 };
  for (const p of places) mix[mixKey(p.tier)] += 1;
  return mix;
}

/** A single pin, or a stack of places at one spot (with `stack` set and no `pid`). */
export type PlaceProps = Mix & {
  pid?: string;
  stack?: string;
  tier?: Tier;
  /** How many places this feature stands for. Clusters add these up. */
  n: number;
  /** How many of them were closed recently. */
  closed: number;
  /** Draw order. Higher draws on top, so B, C and D sit above A. */
  order: number;
};

export type ClosureProps = { pid: string; tier: Tier; closed: true };

export type MapData = {
  /** Every place, closed ones too, so a ring's number is never short. */
  places: Collection<PlaceProps>;
  /** The closed ones again, for the signs that sit on top up close. */
  closures: Collection<ClosureProps>;
  /** Every place at a stacked spot, in snapshot order (public ID). */
  stacks: Map<string, Pin[]>;
  byId: Map<string, Pin>;
};

const ORDER: Record<string, number> = { UNRATED: 0, NEW: 1, A: 2, B: 3, C: 4, D: 5 };
/** Over every letter. */
const ON_TOP = 6;

/** Pins this close together can never split apart on the map, so they share one key. */
export function stackKey(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

function point(lat: number, lng: number): Point {
  return { type: "Point", coordinates: [lng, lat] };
}

export function buildMapData(pins: readonly Pin[]): MapData {
  const byId = new Map<string, Pin>();
  const groups = new Map<string, Pin[]>();
  const closures: Feature<ClosureProps>[] = [];

  for (const p of pins) {
    byId.set(p.id, p);
    if (p.recentlyClosed) {
      closures.push({
        type: "Feature",
        geometry: point(p.lat, p.lng),
        properties: { pid: p.id, tier: p.tier, closed: true },
      });
    }
    const key = stackKey(p.lat, p.lng);
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }

  const places: Feature<PlaceProps>[] = [];
  const stacks = new Map<string, Pin[]>();
  for (const [key, group] of groups) {
    const first = group[0]!;
    const closed = group.filter((p) => p.recentlyClosed).length;
    if (group.length === 1) {
      places.push({
        type: "Feature",
        geometry: point(first.lat, first.lng),
        properties: { pid: first.id, tier: first.tier, ...mixOf(group), n: 1, closed, order: closed ? ON_TOP : (ORDER[first.tier] ?? 0) },
      });
    } else {
      stacks.set(key, group);
      places.push({
        type: "Feature",
        geometry: point(first.lat, first.lng),
        properties: { stack: key, ...mixOf(group), n: group.length, closed, order: ON_TOP },
      });
    }
  }

  return {
    places: { type: "FeatureCollection", features: places },
    closures: { type: "FeatureCollection", features: closures },
    stacks,
    byId,
  };
}
