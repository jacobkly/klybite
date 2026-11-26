import type { Pins, Tier } from "./types";

export type Pin = {
  id: string;
  lat: number;
  lng: number;
  tier: Tier;
  nativeRank: number | null;
  type: string | null;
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
      type: row[i.type] == null ? null : String(row[i.type]),
      recentlyClosed: (flags & RECENTLY_CLOSED) !== 0,
    });
  }
  return out;
}
