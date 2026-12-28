import { tierName } from "@/lib/copy";
import type { Tier } from "@/lib/types";
import styles from "./place.module.css";

const ORDER: Tier[] = ["A", "B", "C", "D", "NEW"];
const LETTER: Record<string, string> = { A: "A", B: "B", C: "C", D: "D", NEW: "New" };

/** The stacked bar alone. It's a picture of numbers, so whatever uses it says them in words. */
export function TierBar({ counts }: { counts: Partial<Record<Tier, number>> }) {
  return (
    <div className={styles.bar} aria-hidden="true">
      {ORDER.filter((tier) => counts[tier]).map((tier) => (
        <span key={tier} className={styles[`seg${tier}`]} style={{ flexGrow: counts[tier] }} />
      ))}
    </div>
  );
}

/** A stacked bar of tiers plus a legend with the numbers, so color is never the only cue. */
export function TierMix({ counts }: { counts: Partial<Record<Tier, number>> }) {
  const parts = ORDER.map((tier) => ({ tier, n: counts[tier] ?? 0 }));
  const total = parts.reduce((sum, p) => sum + p.n, 0);
  if (total === 0) return null;
  return (
    <div className={styles.mix}>
      <TierBar counts={counts} />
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
