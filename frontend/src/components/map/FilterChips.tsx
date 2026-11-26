import { FILTERS, moreFilters } from "@/lib/copy";
import { type Filters, activeCount, toggle } from "@/lib/filters";
import type { Tier } from "@/lib/types";
import { FilterIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import styles from "./map.module.css";

const GRADES: Tier[] = ["A", "B", "C", "D"];

type Props = {
  value: Filters;
  onChange: (next: Filters) => void;
  onMore: () => void;
  disabled: boolean;
};

/**
 * Desktop only (the CSS hides it on smaller screens). The letter grades are one click each,
 * and everything else is behind More filters, which opens the full sheet.
 */
export function FilterChips({ value, onChange, onMore, disabled }: Props) {
  const behind = activeCount(value) - value.tier.length;
  return (
    <div role="group" aria-label={FILTERS.title} className={styles.chips}>
      {GRADES.map((t) => (
        <button
          key={t}
          type="button"
          className={`${styles.glass} ${styles.chip}`}
          aria-pressed={value.tier.includes(t)}
          disabled={disabled}
          onClick={() => onChange(toggle(value, "tier", t))}
        >
          <TierBadge tier={t} size="row" />
        </button>
      ))}
      <button
        type="button"
        className={`${styles.glass} ${styles.chip} ${styles.chipMore}`}
        aria-label={moreFilters(behind)}
        disabled={disabled}
        onClick={onMore}
      >
        <FilterIcon size={16} />
        <span aria-hidden="true">{FILTERS.more}</span>
        {behind > 0 && (
          <span className={`${styles.badge} ${styles.chipBadge} num`} aria-hidden="true">
            {behind}
          </span>
        )}
      </button>
    </div>
  );
}
