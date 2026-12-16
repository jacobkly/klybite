import { UNLISTED_DETAIL, unlistedTitle } from "@/lib/copy";
import { InfoIcon } from "../icons";
import styles from "./rating.module.css";

/** For a place the health department took out of its data. Calm, since we don't know why. */
export function UnlistedNote({ county }: { county: string }) {
  return (
    <div role="status" className={styles.unlisted}>
      <InfoIcon size={20} className={styles.closureIcon} />
      <div>
        <p className={styles.unlistedTitle}>{unlistedTitle(county)}</p>
        <p>{UNLISTED_DETAIL}</p>
      </div>
    </div>
  );
}
