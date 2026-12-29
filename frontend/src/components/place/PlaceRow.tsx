import Link from "next/link";
import { FOOD_TRUCK_NO_LOCATION, NO_LOCATION, officialShort, ratingSentence } from "@/lib/copy";
import { displayName, formatAddress, formatDistance } from "@/lib/format";
import { ratingFromSummary } from "@/lib/place";
import { counterOf, fullName, isStore, type MaybeStore } from "@/lib/stores";
import { ChevronIcon } from "../icons";
import { ClosedTag } from "../rating/Closure";
import { TierBadge } from "../rating/TierBadge";
import styles from "./PlaceRow.module.css";

export type RowPlace = MaybeStore & {
  closed_on?: string | null;
  recently_closed?: boolean;
  /** The counters of a store that were closed lately, by ID. */
  closed_counters?: readonly string[];
  /** Every counter of the store, when `counters` only has the ones the filters left. */
  all_counters?: MaybeStore["counters"];
};

export type RowProps = {
  place: RowPlace;
  now?: Date;
  withCity?: boolean;
  /** One more fact, like when it was inspected. Shows on its own line. */
  extra?: string | null;
};

/**
 * The street, with the city when it helps, or why there's no address. A store always has a street.
 * One made of food trucks already says so, and their address is where the permits are, not the trucks.
 */
export function whereLine(place: RowPlace, withCity: boolean): string | null {
  const trucks = place.counters?.every((c) => c.type === "food_truck");
  if (!place.location && isStore(place) && trucks) return null;
  if (!place.location && !isStore(place)) return place.type === "food_truck" ? FOOD_TRUCK_NO_LOCATION : NO_LOCATION;
  const street = formatAddress(place.address.line1);
  return withCity && place.address.city ? [street, place.address.city].filter(Boolean).join(", ") : street;
}

/** One place in a list. The whole row is the link, and it reads as one sentence. */
export function PlaceRow({ place, now, withCity = false, extra }: RowProps) {
  const r = ratingFromSummary(place);
  const counter = counterOf(place);
  const distance = formatDistance(place.distance_m);
  const official = officialShort(r.nativeLabel, r.nativeRank);
  const where = whereLine(place, withCity);

  const sentence = [
    ratingSentence({ name: fullName(place), ...r, now }),
    distance ? `${distance} away.` : null,
    extra ? `${extra}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Link href={`/p/${place.id}`} className={styles.row} aria-label={sentence}>
      <TierBadge tier={r.tier} size="row" />
      <span className={styles.body}>
        <span className={styles.name}>{displayName(place)}</span>
        {counter && <span className={styles.counter}>{counter}</span>}
        {r.recentlyClosed && <ClosedTag />}
        <span className={styles.meta}>
          {official && <span>{official}</span>}
          {where && <span>{where}</span>}
        </span>
        {extra && <span className={styles.extra}>{extra}</span>}
      </span>
      {distance && <span className={`${styles.distance} num`}>{distance}</span>}
      <ChevronIcon size={18} className={styles.chevron} />
    </Link>
  );
}
