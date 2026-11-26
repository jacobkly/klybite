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
  title,
  lead,
  note,
}: {
  eyebrow: string;
  title: string;
  lead?: ReactNode;
  note?: string | null;
}) {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>{eyebrow}</p>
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

export function Rows({ places, now }: { places: (PlaceSummary | RowPlace)[]; now?: Date }) {
  return (
    <ul className={styles.rows}>
      {places.map((p) => (
        <li key={p.id}>
          <PlaceRow place={p} now={now} withCity />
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

/** The source line every data view ends with. */
export function ListFooter({ attribution, updated }: { attribution: string; updated?: string | null }) {
  return (
    <footer className={styles.source}>
      <p className={styles.updated}>{attributionLine(updated)}</p>
      <p>{attribution}</p>
      <p className={styles.sourceLinks}>
        <Link href="/about">How Klybite rates places</Link>
      </p>
    </footer>
  );
}
