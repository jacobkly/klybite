// Small pieces the chain, area and feed pages share.
import Link from "next/link";
import type { ReactNode } from "react";
import { PAGER, attributionLine } from "@/lib/copy";
import type { PlaceSummary } from "@/lib/types";
import { InfoIcon } from "../icons";
import { PlaceRow, type RowPlace } from "../place/PlaceRow";
import styles from "./lists.module.css";

export function ListHeader({
  eyebrow,
  eyebrowHref,
  title,
  lead,
  note,
}: {
  eyebrow?: string;
  /** Makes the eyebrow a link up a level, like a feed back to Discover. */
  eyebrowHref?: string;
  title: string;
  lead?: ReactNode;
  note?: string | null;
}) {
  return (
    <header className={styles.header}>
      {eyebrow && (
        <p className={styles.eyebrow}>{eyebrowHref ? <Link href={eyebrowHref}>{eyebrow}</Link> : eyebrow}</p>
      )}
      <h1 className={styles.title}>{title}</h1>
      {lead && <p className={styles.lead}>{lead}</p>}
      {note && (
        <p className={styles.note}>
          <InfoIcon size={16} />
          {note}
        </p>
      )}
    </header>
  );
}

export function Rows<P extends PlaceSummary | RowPlace>({
  places,
  now,
  extra,
}: {
  places: P[];
  now?: Date;
  /** An extra line for each row, like the date a feed is about. */
  extra?: (place: P) => string | null;
}) {
  return (
    <ul className={styles.rows}>
      {places.map((p) => (
        <li key={p.id}>
          <PlaceRow place={p} now={now} withCity extra={extra?.(p)} />
        </li>
      ))}
    </ul>
  );
}

export function Pager({ prev, next }: { prev: string | null; next: string | null }) {
  if (!prev && !next) return null;
  return (
    <nav aria-label={PAGER.label} className={styles.pager}>
      {prev && (
        <Link href={prev} className={styles.pageLink}>
          {PAGER.prev}
        </Link>
      )}
      {next && (
        <Link href={next} className={`${styles.pageLink} ${styles.pageNext}`}>
          {PAGER.next}
        </Link>
      )}
    </nav>
  );
}

/** The source line every data view ends with. Names the counties when the list says which. */
export function ListFooter({ attribution, counties = [] }: { attribution: string; counties?: string[] }) {
  return (
    <footer className={styles.source}>
      <p className={styles.updated}>{attributionLine(null, counties)}</p>
      <p>{attribution}</p>
      <p className={styles.sourceLinks}>
        <Link href="/about">How Klybite rates places</Link>
      </p>
    </footer>
  );
}
