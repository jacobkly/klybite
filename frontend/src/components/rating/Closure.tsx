import { CLOSED_TAG, CLOSURE_ADVICE, closureLine } from "@/lib/copy";
import { ClosedIcon, ExternalIcon } from "../icons";
import styles from "./rating.module.css";

/** The strongest warning in the app. Sits above everything on the place page. */
export function ClosureBanner({
  closedOn,
  officialUrl,
}: {
  closedOn: string | null;
  officialUrl: string | null;
}) {
  return (
    <div role="alert" className={styles.closure}>
      <ClosedIcon size={28} className={styles.closureIcon} />
      <div>
        <p className={styles.closureTitle}>{closureLine(closedOn)}</p>
        {officialUrl ? (
          <a href={officialUrl} target="_blank" rel="noopener noreferrer" className={styles.closureLink}>
            {CLOSURE_ADVICE}
            <ExternalIcon size={14} />
          </a>
        ) : (
          <p>{CLOSURE_ADVICE}</p>
        )}
      </div>
    </div>
  );
}

export function ClosedTag() {
  return (
    <span className={styles.closedTag}>
      <ClosedIcon size={13} />
      {CLOSED_TAG}
    </span>
  );
}
