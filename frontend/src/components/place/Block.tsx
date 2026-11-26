import type { ReactNode } from "react";
import styles from "./place.module.css";

/** A titled section on the place, chain, area and feed pages. */
export function Block({
  title,
  wide,
  className,
  children,
}: {
  title: string;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = `block-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const classes = [styles.block, wide ? styles.wide : null, className].filter(Boolean).join(" ");
  return (
    <section aria-labelledby={id} className={classes}>
      <h2 id={id} className={styles.blockTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}
