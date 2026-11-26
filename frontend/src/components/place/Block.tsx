import type { ReactNode } from "react";
import styles from "./place.module.css";

/** A titled section on the place, chain, area and feed pages. */
export function Block({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  const id = `block-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={wide ? `${styles.block} ${styles.wide}` : styles.block}>
      <h2 id={id} className={styles.blockTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}
