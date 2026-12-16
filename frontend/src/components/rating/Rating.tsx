import {
  NEW_LINE,
  OVERRIDE_NOTES,
  WHY_DIFFERENT,
  confidenceLine,
  isLetter,
  newExplainer,
  officialLine,
  onRecordSince,
  percentileLine,
  ratingsDiffer,
  trendText,
  unratedLine,
  whyDifferent,
} from "@/lib/copy";
import type { RatingInput } from "@/lib/place";
import { ExternalIcon } from "../icons";
import { AgeFlag } from "./AgeFlag";
import { ClosedTag } from "./Closure";
import { TierBadge } from "./TierBadge";
import styles from "./rating.module.css";

/**
 * Klybite's rating first, the official one second, always in that order.
 * "hero" is the place page. "card" is for cards, the phone sheet and the share page. List rows
 * don't come with a trend or an inspection count, so those lines only show with a full place.
 */
export function Rating({
  rating,
  variant,
  now,
}: {
  rating: RatingInput;
  variant: "hero" | "card";
  now?: Date;
}) {
  const hero = variant === "hero";
  const letter = isLetter(rating.tier);
  const official = officialLine(rating.nativeLabel, rating.nativeRank, rating.county);
  const differ = ratingsDiffer(rating.tier, rating.nativeRank);
  const trend = trendText(rating.trend);
  const percentile = percentileLine(rating.percentile, rating.county);
  const since = onRecordSince(rating.firstInspection, rating.county);
  const note = rating.overrideReason ? OVERRIDE_NOTES[rating.overrideReason] : undefined;

  return (
    <div className={`${styles.rating} ${styles[variant]}`}>
      <div className={styles.top}>
        <TierBadge tier={rating.tier} size={hero ? "hero" : "card"} withLabel={letter} />
        {trend && (
          <span className={styles.trend}>
            <span aria-hidden="true">{trend.arrow}</span>
            <span>{trend.word}</span>
          </span>
        )}
        {rating.recentlyClosed && !hero && <ClosedTag />}
      </div>

      {!letter && (
        <p className={styles.newLine}>{rating.tier === "NEW" ? NEW_LINE : unratedLine(rating.county)}</p>
      )}

      {official &&
        (hero && rating.officialUrl ? (
          <a href={rating.officialUrl} target="_blank" rel="noopener noreferrer" className={styles.official}>
            {official}
            <ExternalIcon size={14} />
          </a>
        ) : (
          <p className={styles.official}>{official}</p>
        ))}

      {hero && differ && rating.nativeLabel && (
        <details className={styles.disclosure}>
          <summary>{WHY_DIFFERENT}</summary>
          <p>
            {whyDifferent(
              { tier: rating.tier, metric: rating.metric, inspections_used: rating.inspectionsUsed },
              rating.nativeLabel,
              rating.county,
            )}
          </p>
        </details>
      )}

      {percentile && <p className={styles.detail}>{percentile}</p>}

      {letter && rating.inspectionsUsed > 0 && (
        <p className={styles.detail}>{confidenceLine(rating.inspectionsUsed)}</p>
      )}

      {hero && note && <p className={styles.note}>{note}</p>}

      {hero && rating.tier === "NEW" && (
        <>
          {since && <p className={styles.detail}>{since}</p>}
          <details className={styles.disclosure}>
            <summary>What does this mean?</summary>
            <p>{newExplainer(rating.county)}</p>
          </details>
        </>
      )}

      <AgeFlag lastInspection={rating.lastInspection} short={!hero} now={now} />
    </div>
  );
}
