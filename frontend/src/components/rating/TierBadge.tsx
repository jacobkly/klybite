import { isLetter, tierName } from "@/lib/copy";
import type { Tier } from "@/lib/types";
import styles from "./TierBadge.module.css";

export type BadgeSize = "row" | "card" | "hero";

/**
 * The Klybite rating mark: a letter in a rounded square, in the tier color.
 * NEW and UNRATED get a gray tile with a dash and never a made-up letter.
 */
export function TierBadge({
  tier,
  size,
  withLabel = false,
}: {
  tier: Tier;
  size: BadgeSize;
  withLabel?: boolean;
}) {
  const letter = isLetter(tier);
  const badge = (
    <span
      role="img"
      aria-label={tierName(tier)}
      className={`${styles.badge} ${styles[size]} ${letter ? styles[`tier${tier}`] : styles.neutral}`}
    >
      {letter ? (
        <span aria-hidden="true">{tier}</span>
      ) : (
        <span aria-hidden="true" className={styles.dash} />
      )}
    </span>
  );
  if (!withLabel) return badge;
  return (
    <span className={styles.labelled}>
      {badge}
      <span className={styles.label} aria-hidden="true">
        Klybite
      </span>
    </span>
  );
}
