import Link from "next/link";
import { FEEDS } from "@/lib/copy";
import { FEED_PREVIEW, feedCount, feedItems, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import { ChevronIcon } from "../icons";
import { FEED_ORDER, FeedRows, ListFooter, ListHeader, Section } from "./ListParts";
import { FeedMap } from "./ListMaps";
import styles from "./lists.module.css";

/** Discover (S9). The first few places of each feed, with a map of them all on desktops. */
export function DiscoverView({ bundle, now }: { bundle: FeedsBundle; now?: Date }) {
  const shown = FEED_ORDER.flatMap((slug) => preview(bundle, slug));
  const located = shown.some((p) => p.location);

  return (
    <article className={styles.page} data-map={located ? "feed" : undefined}>
      <div className={`${styles.layout} ${styles.single}`}>
        <ListHeader title={FEEDS.title} lead={FEEDS.lead} />
        <div className={`${styles.main} ${styles.feeds}`}>
          {FEED_ORDER.map((slug) => (
            <FeedPreview key={slug} slug={slug} bundle={bundle} now={now} />
          ))}
        </div>
        {located && <FeedMap label={FEEDS.mapAll} places={shown} />}
      </div>
      <ListFooter attribution={bundle.attribution} />
    </article>
  );
}

const preview = (bundle: FeedsBundle, slug: FeedSlug) => feedItems(bundle.feeds, slug).slice(0, FEED_PREVIEW);

function FeedPreview({ slug, bundle, now }: { slug: FeedSlug; bundle: FeedsBundle; now?: Date }) {
  const { title, about } = FEEDS[slug];
  const items = preview(bundle, slug);
  const count = feedCount(slug, bundle.feeds);

  return (
    <Section title={title} look={slug === "recent-closures" ? "black" : "plain"}>
      <p className={styles.muted}>
        {count && <span className={styles.count}>{count}</span>} {about}
      </p>
      {items.length > 0 ? (
        <>
          <FeedRows slug={slug} items={items} now={now} />
          <Link href={`/discover/${slug}`} className={styles.seeAll} aria-label={`${FEEDS.seeAll} ${title.toLowerCase()}`}>
            {FEEDS.seeAll}
            <ChevronIcon size={16} />
          </Link>
        </>
      ) : (
        <p className={styles.muted}>{FEEDS.empty}</p>
      )}
    </Section>
  );
}
