import { SEARCH } from "@/lib/copy";
import { LocateIcon } from "../icons";
import styles from "./search.module.css";
import type { Located } from "./useHere";

/** How the results are ordered, and the way to order them by distance. */
export function Sort({ locating, locate }: Located) {
  if (locating === "on") {
    return (
      <p className={styles.sort}>
        <span className={styles.sortName}>
          <LocateIcon size={16} />
          {SEARCH.closest}
        </span>
        <span className={styles.quiet}>{SEARCH.locationPrivate}</span>
      </p>
    );
  }
  return (
    <div className={styles.sort}>
      <span className={styles.sortName}>{SEARCH.bestMatch}</span>
      <button type="button" className={styles.textButton} onClick={locate} disabled={locating === "finding"}>
        <LocateIcon size={16} />
        {locating === "finding" ? SEARCH.locating : SEARCH.useLocation}
      </button>
      {locating === "failed" && <span className={styles.quiet}>{SEARCH.locationFailed}</span>}
    </div>
  );
}
