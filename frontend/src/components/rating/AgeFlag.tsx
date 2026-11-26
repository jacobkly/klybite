import { ageLong, ageShort, isAgeFlagged } from "@/lib/format";
import { ClockIcon } from "../icons";
import styles from "./rating.module.css";

/** Orange flag once the last inspection is more than 12 months old. Cards and place page only. */
export function AgeFlag({
  lastInspection,
  short = false,
  now,
}: {
  lastInspection: string | null;
  short?: boolean;
  now?: Date;
}) {
  if (!lastInspection || !isAgeFlagged(lastInspection, now)) return null;
  return (
    <span className={styles.age}>
      <ClockIcon size={short ? 14 : 16} />
      <span>{short ? ageShort(lastInspection, now) : ageLong(lastInspection, now)}</span>
    </span>
  );
}
