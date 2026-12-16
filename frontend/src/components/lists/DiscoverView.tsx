import Link from "next/link";
import { FEEDS } from "@/lib/copy";
import { FEED_PREVIEW, FEED_SLUGS, feedCount, feedItems, feedNote, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import { ChevronIcon } from "../icons";
import { Block } from "../place/Block";
import place from "../place/place.module.css";
import { ListFooter, ListHeader, Rows } from "./ListParts";
import { FeedMap } from "./ListMaps";
import styles from "./lists.module.css";

/** Discover (S9). The first few places of each feed, with a map of them all on desktops. */
export function DiscoverView({ bundle, now }: { bundle: FeedsBundle; now?: Date }) {
  const shown = FEED_SLUGS.flatMap((slug) => preview(bundle, slug));
  const located = shown.some((p) => p.location);

  return (
    <article className={styles.page} data-map={located ? "feed" : undefined}>
      <div className={`${styles.layout} ${styles.single}`}>
        <ListHeader title={FEEDS.title} lead={FEEDS.lead} />
        <div className={`${styles.main} ${styles.feeds}`}>
          {FEED_SLUGS.map((slug) => (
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
    <Block title={title}>
      <p className={place.muted}>{about}</p>
      {count && <p className={styles.count}>{count}</p>}
      {items.length > 0 ? (
        <>
          <Rows places={items} now={now} extra={(p) => feedNote(slug, p)} />
          <Link href={`/discover/${slug}`} className={styles.seeAll} aria-label={`${FEEDS.seeAll} ${title.toLowerCase()}`}>
            {FEEDS.seeAll}
            <ChevronIcon size={16} />
          </Link>
        </>
      ) : (
        <p className={place.muted}>{FEEDS.empty}</p>
      )}
    </Block>
  );
}
