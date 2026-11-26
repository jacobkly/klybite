import Link from "next/link";
import { FOOD_TRUCK_NO_LOCATION, NO_LOCATION, officialShort, ratingSentence } from "@/lib/copy";
import { displayName, formatAddress, formatDistance } from "@/lib/format";
import { ratingFromSummary } from "@/lib/place";
import type { PlaceSummary } from "@/lib/types";
import { ChevronIcon } from "../icons";
import { ClosedTag } from "../rating/Closure";
import { TierBadge } from "../rating/TierBadge";
import styles from "./PlaceRow.module.css";

export type RowPlace = PlaceSummary & { closed_on?: string | null; recently_closed?: boolean };

/** One place in a list. The whole row is the link, and it reads as one sentence. */
export function PlaceRow({
  place,
  now,
  withCity = false,
  extra,
}: {
  place: RowPlace;
  now?: Date;
  withCity?: boolean;
  /** One more fact, like when it was inspected. Shows on its own line. */
  extra?: string | null;
}) {
  const r = ratingFromSummary(place);
  const name = displayName(place);
  const distance = formatDistance(place.distance_m);
  const official = officialShort(r.nativeLabel, r.nativeRank);
  const street = formatAddress(place.address.line1);
  const where = place.location
    ? withCity && place.address.city
      ? [street, place.address.city].filter(Boolean).join(", ")
      : street
    : place.type === "food_truck"
      ? FOOD_TRUCK_NO_LOCATION
      : NO_LOCATION;

  const sentence = [
    ratingSentence({ name, ...r, now }),
    distance ? `${distance} away.` : null,
    extra ? `${extra}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Link href={`/p/${place.id}`} className={styles.row} aria-label={sentence}>
      <TierBadge tier={r.tier} size="row" />
      <span className={styles.body}>
        <span className={styles.name}>{name}</span>
        <span className={styles.meta}>
          {official && <span>{official}</span>}
          {where && <span className={place.location ? undefined : styles.note}>{where}</span>}
        </span>
        {extra && <span className={styles.extra}>{extra}</span>}
      </span>
      {r.recentlyClosed && <ClosedTag />}
      {distance && <span className={`${styles.distance} num`}>{distance}</span>}
      <ChevronIcon size={16} className={styles.chevron} />
    </Link>
  );
}
