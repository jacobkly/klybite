import Link from "next/link";
import { HOME } from "@/lib/copy";
import { WAYS_IN } from "@/lib/ways-in";
import styles from "./ExploreMenu.module.css";

/** Ways in without a name to type. `without` drops links the page already has. */
export function ExploreMenu({ without = [] }: { without?: string[] }) {
  return (
    <nav aria-label={HOME.explore} className={styles.menu}>
      {WAYS_IN.filter((m) => !without.includes(m.href)).map(({ label, href }) => (
        <Link key={href} href={href} className={styles.link}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
