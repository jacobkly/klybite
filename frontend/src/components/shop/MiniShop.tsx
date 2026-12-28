import Link from "next/link";
import { Awning } from "./Awning";
import type { ShopTone } from "./tones";
import styles from "./shop.module.css";

/** A small drawn shop that's one big link. A number and a few words hang in its window. */
export function MiniShop({
  href,
  name,
  tone,
  count,
  words,
}: {
  href: string;
  /** Painted on the band over the window. */
  name: string;
  tone: ShopTone;
  /** Null when it didn't load, so the words have to work alone. */
  count: number | null;
  words: string;
}) {
  return (
    <Link href={href} className={styles.mini} data-tone={tone}>
      <span className={styles.band}>
        {name}
        <span className="visually-hidden">. </span>
      </span>
      <Awning tone={tone} />
      <span className={styles.window}>
        {count !== null && <span className={`${styles.number} num`}>{count.toLocaleString("en-US")}</span>}{" "}
        <span className={styles.words} data-alone={count === null || undefined}>
          {words}
        </span>
      </span>
      <span className={styles.miniDoor} aria-hidden="true" />
    </Link>
  );
}

/** Shops side by side on one pavement. */
export function Street({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <nav aria-label={label} className={styles.street}>
      {children}
    </nav>
  );
}
