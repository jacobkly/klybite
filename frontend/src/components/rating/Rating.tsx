import { confidenceLine, isLetter, noOfficialLine, officialLine, tierWords, trendText } from "@/lib/copy";
import type { RatingInput } from "@/lib/place";
import { AgeFlag } from "./AgeFlag";
import { ClosedTag } from "./Closure";
import { TierBadge } from "./TierBadge";
import styles from "./rating.module.css";

/**
 * The rating on a card, the phone sheet and the share page: the letter and what it means, then
 * the official result, always in that order. The place page has the whole `Sign`. List rows don't
 * come with a trend or an inspection count, so those only show with a full place.
 */
export function Rating({ rating, now }: { rating: RatingInput; now?: Date }) {
  const trend = trendText(rating.trend);
  return (
    <div className={styles.rating}>
      <div className={styles.top}>
        <TierBadge tier={rating.tier} size="card" />
        <div>
          <p className={styles.words}>{tierWords(rating.tier)}</p>
          <p className={styles.official}>
            {officialLine(rating.nativeLabel, rating.nativeRank, rating.county) ?? noOfficialLine(rating.county)}
          </p>
        </div>
      </div>
      {(rating.recentlyClosed || trend) && (
        <div className={styles.tags}>
          {rating.recentlyClosed && <ClosedTag />}
          {trend && (
            <span className={styles.trend}>
              <span aria-hidden="true">{trend.arrow}</span>
              <span>{trend.word}</span>
            </span>
          )}
        </div>
      )}
      {isLetter(rating.tier) && rating.inspectionsUsed > 0 && (
        <p className={styles.detail}>{confidenceLine(rating.inspectionsUsed)}</p>
      )}
      <AgeFlag lastInspection={rating.lastInspection} short now={now} />
    </div>
  );
}
