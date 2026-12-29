// Small pieces the chain, area and feed pages share.
import Link from "next/link";
import type { ReactNode } from "react";
import { PAGER, attributionLine } from "@/lib/copy";
import { feedNote, type FeedItem, type FeedSlug } from "@/lib/lists";
import type { Tier } from "@/lib/types";
import { InfoIcon } from "../icons";
import { ShopBand } from "../shop/ShopBand";
import type { ShopTone } from "../shop/tones";
import type { RowPlace } from "../place/PlaceRow";
import { ListRow } from "../place/StoreRow";
import { TierBadge } from "../rating/TierBadge";
import styles from "./lists.module.css";

/** Closures lead Discover, since they matter most to someone picking a place tonight. */
export const FEED_ORDER: FeedSlug[] = ["recent-closures", "biggest-improvements", "recently-inspected"];

/** Each feed's awning, the same as its shop on Discover. */
export const FEED_TONES: Record<FeedSlug, ShopTone> = {
  "recent-closures": "ink",
  "biggest-improvements": "A",
  "recently-inspected": "blue",
};

export function ListHeader({
  eyebrow,
  eyebrowHref,
  title,
  lead,
  note,
  look = "plain",
  awning,
}: {
  eyebrow?: string;
  /** Makes the eyebrow a link up a level, like a feed back to Discover. */
  eyebrowHref?: string;
  title: string;
  lead?: ReactNode;
  note?: string | null;
  /** "band" puts the title on a black band, like the name over a shop or on a street sign. */
  look?: "plain" | "band";
  /** The awning under the band. */
  awning?: ShopTone;
}) {
  const heading = <h1 className={styles.title}>{title}</h1>;
  return (
    <header className={styles.header}>
      {eyebrow && (
        <p className={styles.eyebrow}>{eyebrowHref ? <Link href={eyebrowHref}>{eyebrow}</Link> : eyebrow}</p>
      )}
      {look === "band" ? <ShopBand tone={awning}>{heading}</ShopBand> : heading}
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

/**
 * A titled part of a page. Plain by default, on a gray band across the window, on a soft gray
 * panel in a column, or on black, which is only for closures. Screen readers find it by its title.
 */
export function Section({
  title,
  look = "plain",
  children,
}: {
  title: string;
  look?: "plain" | "band" | "panel" | "black";
  children: ReactNode;
}) {
  const id = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={styles.section} data-look={look}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}

/** Label and number pairs, like an average. One without a number is left out. */
export function Facts({ facts }: { facts: { label: string; value: string | null }[] }) {
  const known = facts.filter((f) => f.value !== null);
  if (known.length === 0) return null;
  return (
    <dl className={styles.facts}>
      {known.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className="num">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Rows<P extends RowPlace>({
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
          <OldLetter was={(p as FeedItem).was} />
          <ListRow place={p} now={now} withCity extra={extra?.(p)} />
        </li>
      ))}
    </ul>
  );
}

/**
 * A feed's places, each with the fact that put it there. A closure's row already says the day it
 * closed, so it skips the Closed tag, which would push that date off a phone.
 */
export function FeedRows({ slug, items, now }: { slug: FeedSlug; items: FeedItem[]; now?: Date }) {
  const notes = new Map(items.map((p) => [p.id, feedNote(slug, p)]));
  const places = items.map((p) => (notes.get(p.id) && p.closed_on ? { ...p, closed_on: null } : p));
  return <Rows places={places} now={now} extra={(p) => notes.get(p.id) ?? null} />;
}

/** The letter a place had a year ago, in front of the one it has now. The row says it in words. */
function OldLetter({ was }: { was: FeedItem["was"] }) {
  if (!was) return null;
  return (
    <span className={styles.old} aria-hidden="true">
      <TierBadge tier={was.tier as Tier} size="row" />
      <svg viewBox="0 0 24 12" width="24" height="12" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M1 6h20M16 1l5 5-5 5" />
      </svg>
    </span>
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
