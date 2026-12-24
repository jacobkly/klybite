import type { ReactNode } from "react";
import { MAP, outOfInView, placesInView, shareWithA } from "@/lib/copy";
import { MIX_KEYS, type Mix } from "@/lib/map-data";
import { MapKey } from "./MapKey";
import styles from "./MapSummary.module.css";
import { mixTotal } from "./rings";

type Props = {
  /** How many places the map shows right now. */
  shown: number;
  /** The letters of the places in view, before the letter filter. Null while they load. */
  mix: Mix | null;
  /** The letter switches. */
  children: ReactNode;
};

/** What the map says about the part on screen: how many places, and how they're doing. Desktop only. */
export function MapSummary({ shown, mix, children }: Props) {
  const total = mix ? mixTotal(mix) : 0;
  const rated = mix ? total - mix.NEW : 0;
  // With a letter picked, the share would read as if it was about the few places left
  const line = shown < total ? outOfInView(total) : mix && rated > 0 ? shareWithA(mix.A / rated) : null;
  return (
    <section className={styles.summary} aria-label={MAP.summary}>
      <div>
        <h2 className={styles.title}>{mix ? placesInView(shown) : MAP.loading}</h2>
        {line && <p className={styles.share}>{line}</p>}
      </div>
      <div className={styles.mix} aria-hidden="true">
        {mix &&
          MIX_KEYS.filter((k) => mix[k] > 0).map((k) => <span key={k} data-tier={k} style={{ flexGrow: mix[k] }} />)}
      </div>
      {children}
      <p className={styles.hint}>{MAP.pickLetter}</p>
      <MapKey inPanel />
    </section>
  );
}
