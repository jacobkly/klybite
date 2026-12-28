import Link from "next/link";
import { FEEDS } from "@/lib/copy";
import { feedCount, feedItems, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import { FEED_ORDER, FEED_TONES, FeedRows, ListFooter, ListHeader } from "./ListParts";
import { FeedMap } from "./ListMaps";
import styles from "./lists.module.css";

/** One feed in full (S9), with links across to the other two and a map beside it on desktops. */
export function FeedView({ bundle, slug, now }: { bundle: FeedsBundle; slug: FeedSlug; now?: Date }) {
  const items = feedItems(bundle.feeds, slug);
  const count = feedCount(slug, bundle.feeds);
  const located = items.some((p) => p.location);

  return (
    <article className={styles.page} data-map={located ? "feed" : undefined}>
      <div className={`${styles.layout} ${styles.single}`}>
        <ListHeader
          eyebrow={FEEDS.title}
          eyebrowHref="/discover"
          title={FEEDS[slug].title}
          lead={FEEDS[slug].about}
          look="band"
          awning={FEED_TONES[slug]}
        />

        <div className={styles.main}>
          <nav aria-label={FEEDS.navLabel} className={styles.tabs}>
            {FEED_ORDER.map((s) => (
              <Link
                key={s}
                href={`/discover/${s}`}
                className={styles.tab}
                aria-current={s === slug ? "page" : undefined}
              >
                {FEEDS[s].short}
              </Link>
            ))}
          </nav>

          <section
            className={styles.section}
            data-look={slug === "recent-closures" ? "black" : undefined}
            aria-label={FEEDS[slug].title}
          >
            {count && <p className={styles.count}>{count}</p>}
            {items.length > 0 ? (
              <FeedRows slug={slug} items={items} now={now} />
            ) : (
              <p className={styles.muted}>{FEEDS.empty}</p>
            )}
          </section>
        </div>

        {located && <FeedMap key={slug} label={FEEDS.mapOne} places={items} />}
      </div>

      <ListFooter attribution={bundle.attribution} />
    </article>
  );
}
