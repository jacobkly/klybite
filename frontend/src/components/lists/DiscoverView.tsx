import Link from "next/link";
import { FEEDS } from "@/lib/copy";
import { FEED_PREVIEW, FEED_SLUGS, feedCount, feedItems, feedNote, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import { ChevronIcon } from "../icons";
import { Block } from "../place/Block";
import place from "../place/place.module.css";
import { ListFooter, ListHeader, Rows } from "./ListParts";
import styles from "./lists.module.css";

/** Discover (S9). The first few places of each feed, side by side on wide screens. */
export function DiscoverView({ bundle, now }: { bundle: FeedsBundle; now?: Date }) {
  return (
    <article className={styles.page}>
      <ListHeader title={FEEDS.title} lead={FEEDS.lead} />
      <div className={styles.feeds}>
        {FEED_SLUGS.map((slug) => (
          <FeedPreview key={slug} slug={slug} bundle={bundle} now={now} />
        ))}
      </div>
      <ListFooter attribution={bundle.attribution} />
    </article>
  );
}

function FeedPreview({ slug, bundle, now }: { slug: FeedSlug; bundle: FeedsBundle; now?: Date }) {
  const { title, about } = FEEDS[slug];
  const items = feedItems(bundle.feeds, slug).slice(0, FEED_PREVIEW);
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
