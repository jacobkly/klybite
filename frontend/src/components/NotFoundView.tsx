import Link from "next/link";
import { MapIcon, SearchIcon } from "./icons";
import styles from "./NotFoundView.module.css";

/** A calm dead end that points somewhere useful. */
export function NotFoundView({ title, body }: { title: string; body: string }) {
  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.body}>{body}</p>
      <form role="search" action="/search" className={styles.form}>
        <input
          type="search"
          name="q"
          aria-label="Search places"
          placeholder="Name or address"
          className={styles.input}
          autoComplete="off"
        />
        <button type="submit" className={styles.submit}>
          <SearchIcon />
          <span>Search</span>
        </button>
      </form>
      <Link href="/map" className={styles.map}>
        <MapIcon />
        Open the map
      </Link>
    </div>
  );
}
