import { ratingFromSummary } from "./place";
import { type MaybeStore, permitsOf } from "./stores";
import type { Pins, Tier } from "./types";

export type Pin = {
  id: string;
  lat: number;
  lng: number;
  tier: Tier;
  nativeRank: number | null;
  /** The official label, when it has no rank to go by. */
  nativeLabel?: string | null;
  type: string | null;
  /** The county that inspects it, like "us-wa-king". */
  county?: string | null;
  /** Closed by the health department in the last 90 days. */
  recentlyClosed: boolean;
};

const RECENTLY_CLOSED = 1;
const PERMANENTLY_CLOSED = 2;

/** Turns the compact pin rows into objects. Permanently closed places are left out. */
export function decodePins(pins: Pins): Pin[] {
  const at = (name: string) => pins.fields.indexOf(name);
  const i = {
    id: at("id"),
    lat: at("lat"),
    lng: at("lng"),
    tier: at("tier"),
    rank: at("native_rank"),
    flags: at("flags"),
    type: at("type"),
    county: at("jurisdiction"),
    label: at("native_label"),
  };
  const out: Pin[] = [];
  for (const row of pins.rows) {
    const flags = Number(row[i.flags] ?? 0);
    if (flags & PERMANENTLY_CLOSED) continue;
    out.push({
      id: String(row[i.id]),
      lat: Number(row[i.lat]),
      lng: Number(row[i.lng]),
      tier: (row[i.tier] ?? "UNRATED") as Tier,
      nativeRank: row[i.rank] == null ? null : Number(row[i.rank]),
      nativeLabel: row[i.label] == null ? null : String(row[i.label]),
      type: row[i.type] == null ? null : String(row[i.type]),
      county: row[i.county] == null ? null : String(row[i.county]),
      recentlyClosed: (flags & RECENTLY_CLOSED) !== 0,
    });
  }
  return out;
}

/** A place from a list. Feeds say when it closed, other lists don't know. */
type ListPlace = MaybeStore & { closed_on?: string | null; recently_closed?: boolean };

/** Pins for the places in a list, one for each counter in a store. None for a place we couldn't put on the map. */
export function pinsFromPlaces(places: readonly ListPlace[]): Pin[] {
  const out = new Map<string, Pin>();
  for (const p of places.flatMap(permitsOf)) {
    if (!p.location) continue;
    const { recentlyClosed, tier, nativeRank, nativeLabel: label } = ratingFromSummary(p);
    const seen = out.get(p.id);
    if (seen) {
      // The same place can be in two feeds, and only one of them knows it closed.
      seen.recentlyClosed ||= recentlyClosed;
      continue;
    }
    const { lat, lng } = p.location;
    const county = p.jurisdiction.slug;
    const nativeLabel = nativeRank ? null : label;
    out.set(p.id, { id: p.id, lat, lng, tier, nativeRank, nativeLabel, type: p.type ?? null, county, recentlyClosed });
  }
  return [...out.values()];
}
