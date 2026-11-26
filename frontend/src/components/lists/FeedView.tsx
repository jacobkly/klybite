import Link from "next/link";
import { FEEDS } from "@/lib/copy";
import { FEED_SLUGS, feedCount, feedItems, feedNote, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import place from "../place/place.module.css";
import { ListFooter, ListHeader, Rows } from "./ListParts";
import styles from "./lists.module.css";

/** One feed in full (S9), with links across to the other two. */
export function FeedView({ bundle, slug, now }: { bundle: FeedsBundle; slug: FeedSlug; now?: Date }) {
  const items = feedItems(bundle.feeds, slug);
  const count = feedCount(slug, bundle.feeds);

  return (
    <article className={`${styles.page} ${styles.narrow}`}>
      <ListHeader eyebrow={FEEDS.title} eyebrowHref="/discover" title={FEEDS[slug].title} lead={FEEDS[slug].about} />

      <nav aria-label={FEEDS.navLabel} className={styles.tabs}>
        {FEED_SLUGS.map((s) => (
          <Link
            key={s}
            href={`/discover/${s}`}
            className={styles.tab}
            aria-current={s === slug ? "page" : undefined}
          >
            {FEEDS[s].title}
          </Link>
        ))}
      </nav>

      <section className={styles.list} aria-label={FEEDS[slug].title}>
        {count && <p className={styles.count}>{count}</p>}
        {items.length > 0 ? (
          <Rows places={items} now={now} extra={(p) => feedNote(slug, p)} />
        ) : (
          <p className={place.muted}>{FEEDS.empty}</p>
        )}
      </section>

      <ListFooter attribution={bundle.attribution} />
    </article>
  );
}
