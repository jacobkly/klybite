import { SHORT_HISTORY_DETAIL, shortHistoryTitle } from "@/lib/copy";
import { InfoIcon } from "../icons";
import styles from "./rating.module.css";

/** For a county that only posts its latest inspections, so nobody reads a short record as a clean one. */
export function ShortHistoryNote({ county }: { county: string }) {
  return (
    <div role="note" className={styles.unlisted}>
      <InfoIcon size={28} className={styles.closureIcon} />
      <div>
        <p className={styles.unlistedTitle}>{shortHistoryTitle(county)}</p>
        <p>{SHORT_HISTORY_DETAIL}</p>
      </div>
    </div>
  );
}
