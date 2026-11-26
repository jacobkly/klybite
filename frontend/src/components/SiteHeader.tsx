import Link from "next/link";
import { MapIcon, SearchIcon } from "./icons";
import styles from "./SiteHeader.module.css";

/** The bar on content pages. The map has its own floating chrome instead. */
export function SiteHeader() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link href="/" className={styles.wordmark}>
          Klybite
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          <Link href="/search" className={styles.link}>
            <SearchIcon />
            <span>Search</span>
          </Link>
          <Link href="/map" className={styles.link}>
            <MapIcon />
            <span>Map</span>
          </Link>
          <Link href="/about" className={`${styles.link} ${styles.text}`}>
            About
          </Link>
        </nav>
      </div>
    </header>
  );
}
