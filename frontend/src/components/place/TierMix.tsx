import { tierName } from "@/lib/copy";
import type { Tier } from "@/lib/types";
import styles from "./place.module.css";

const ORDER: Tier[] = ["A", "B", "C", "D", "NEW"];
const LETTER: Record<string, string> = { A: "A", B: "B", C: "C", D: "D", NEW: "New" };

/** A stacked bar of tiers plus a legend with the numbers, so color is never the only cue. */
export function TierMix({ counts }: { counts: Partial<Record<Tier, number>> }) {
  const parts = ORDER.map((tier) => ({ tier, n: counts[tier] ?? 0 }));
  const total = parts.reduce((sum, p) => sum + p.n, 0);
  if (total === 0) return null;
  return (
    <div className={styles.mix}>
      <div className={styles.bar} aria-hidden="true">
        {parts
          .filter((p) => p.n > 0)
          .map((p) => (
            <span
              key={p.tier}
              className={styles[`seg${p.tier}`]}
              style={{ flexGrow: p.n }}
            />
          ))}
      </div>
      <ul className={styles.legend}>
        {parts.map((p) => (
          <li key={p.tier}>
            <span className={`${styles.key} ${styles[`seg${p.tier}`]}`} aria-hidden="true" />
            <span aria-hidden="true">{LETTER[p.tier]}</span>
            <span className="num" aria-hidden="true">{p.n.toLocaleString("en-US")}</span>
            <span className="visually-hidden">{`${tierName(p.tier)}: ${p.n.toLocaleString("en-US")}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
