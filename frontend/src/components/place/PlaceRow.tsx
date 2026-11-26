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
export function PlaceRow({ place, now }: { place: RowPlace; now?: Date }) {
  const r = ratingFromSummary(place);
  const name = displayName(place);
  const distance = formatDistance(place.distance_m);
  const official = officialShort(r.nativeLabel, r.nativeRank);
  const where = place.location
    ? formatAddress(place.address.line1)
    : place.type === "food_truck"
      ? FOOD_TRUCK_NO_LOCATION
      : NO_LOCATION;

  const sentence = [
    ratingSentence({ name, ...r, now }),
    distance ? `${distance} away.` : null,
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
      </span>
      {r.recentlyClosed && <ClosedTag />}
      {distance && <span className={`${styles.distance} num`}>{distance}</span>}
      <ChevronIcon size={16} className={styles.chevron} />
    </Link>
  );
}
