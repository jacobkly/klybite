import { MAP, resultCount } from "@/lib/copy";
import { type Filters, toggle } from "@/lib/filters";
import { MIX_KEYS, type Mix } from "@/lib/map-data";
import type { Tier } from "@/lib/types";
import { TierBadge } from "../rating/TierBadge";
import styles from "./MapSummary.module.css";
import { shortCount } from "./rings";

type Props = { value: Filters; mix: Mix; onChange: (next: Filters) => void; disabled: boolean };

/** The letters with how many places have each. Each one is a switch that shows only its places. */
export function LetterKeys({ value, mix, onChange, disabled }: Props) {
  return (
    <div role="group" aria-label={MAP.letters} className={styles.keys}>
      {MIX_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          className={styles.key}
          aria-pressed={value.tier.includes(key)}
          disabled={disabled}
          onClick={() => onChange(toggleKey(value, key))}
        >
          <TierBadge tier={key} size="row" />
          <span className="num" aria-hidden="true">
            {shortCount(mix[key])}
          </span>
          <span className="visually-hidden">{resultCount(mix[key])}</span>
        </button>
      ))}
    </div>
  );
}

/** The dash stands for both kinds of no letter, so they go on and off together. */
function toggleKey(f: Filters, key: Tier): Filters {
  if (key !== "NEW") return toggle(f, "tier", key);
  const on = f.tier.includes("NEW");
  return (["NEW", "UNRATED"] as const).reduce(
    (next, tier) => (next.tier.includes(tier) === on ? toggle(next, "tier", tier) : next),
    f,
  );
}
