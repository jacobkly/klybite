import {
  SIGN,
  WHY_DIFFERENT,
  isLetter,
  noOfficialLine,
  officialShort,
  onRecordSince,
  ownResult,
  ratingsDiffer,
  tierName,
  tierWords,
  whyDifferent,
  whyLine,
} from "@/lib/copy";
import { isAgeFlagged } from "@/lib/format";
import type { RatingInput } from "@/lib/place";
import { AgeFlag } from "./AgeFlag";
import styles from "./Sign.module.css";

const LETTERS = ["A", "B", "C", "D"] as const;

type Props = {
  rating: RatingInput;
  /** Hangs it from a hook on two cords. It swings a little and settles, once. */
  hung?: boolean;
  /** Adds where the letter came from, for the place page. */
  reason?: boolean;
  now?: Date;
};

/**
 * The Klybite rating as a sign in a shop window: the whole scale with this place's letter big,
 * what that means in a few words, then the health department's own result, exactly as published.
 */
export function Sign({ rating, hung = false, reason = false, now }: Props) {
  const { tier, county, nativeLabel } = rating;
  const letter = isLetter(tier);
  const official = officialShort(nativeLabel, rating.nativeRank);
  // With a short history the first one we have isn't the first one they had
  const since = tier === "NEW" && !rating.shortHistory ? onRecordSince(rating.firstInspection, county) : null;

  const sign = (
    <div className={styles.sign} data-tier={tier}>
      <p className={styles.title}>{SIGN.title}</p>
      <div className={styles.scale} role="img" aria-label={letter ? `${tierName(tier)}, on a scale from A to D` : tierName(tier)}>
        {!letter && (
          <span className={styles.on} aria-hidden="true">
            <span className={styles.dash} />
          </span>
        )}
        {LETTERS.map((l) => (
          <span key={l} className={l === tier ? styles.on : styles.off} aria-hidden="true">
            {l}
          </span>
        ))}
      </div>
      <p className={styles.words}>{tierWords(tier)}</p>
      {reason && (
        <p className={styles.why}>
          {whyLine(rating)}
          {since && ` ${since}`}
        </p>
      )}
      {isAgeFlagged(rating.lastInspection, now) && (
        <p className={styles.age}>
          <AgeFlag lastInspection={rating.lastInspection} now={now} />
        </p>
      )}
      <div className={styles.official}>
        {official ? (
          <>
            <p className={styles.result}>{official}</p>
            <p className={styles.county}>{ownResult(county)}</p>
          </>
        ) : (
          <p className={styles.county}>{noOfficialLine(county)}</p>
        )}
        {reason && nativeLabel && ratingsDiffer(tier, rating.nativeRank) && (
          <details className={styles.differ}>
            <summary>{WHY_DIFFERENT}</summary>
            <p>
              {whyDifferent(
                { tier, metric: rating.metric, inspections_used: rating.inspectionsUsed },
                nativeLabel,
                county,
              )}
            </p>
          </details>
        )}
      </div>
    </div>
  );

  if (!hung) return sign;
  return (
    <div className={styles.hung}>
      <span className={styles.hook} aria-hidden="true" />
      <svg className={styles.cords} viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
        <path d="M100 4 24 60M100 4 176 60" />
      </svg>
      {sign}
    </div>
  );
}
