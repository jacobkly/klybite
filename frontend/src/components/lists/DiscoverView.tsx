import Link from "next/link";
import { DISCOVER, FEEDS, chainShare, locationsCount, placesCount } from "@/lib/copy";
import type { City, DiscoverBundle } from "@/lib/discover";
import { FEED_PREVIEW, feedCount, feedItems, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import type { ChainSummary } from "@/lib/types";
import { ChevronIcon } from "../icons";
import { TierBar } from "../place/TierMix";
import { MiniShop, Street } from "../shop/MiniShop";
import { FEED_ORDER, FEED_TONES, FeedRows, ListFooter, ListHeader, Section } from "./ListParts";
import { FeedMap } from "./ListMaps";
import { DataStory } from "./DataStory";
import styles from "./discover.module.css";
import lists from "./lists.module.css";

/** Cities that get a bar. The rest are plain links under them. */
const CITIES_SHOWN = 8;

/**
 * Discover (S9). A page to read: a short story told with the numbers, then what changed lately,
 * how the big chains do and how each city does. The map is small and sits beside the closures. Searching happens on the map page.
 */
const LETTERS = ["A", "B", "C", "D"] as const;

export function DiscoverView({ bundle, now }: { bundle: DiscoverBundle; now?: Date }) {
  const { feeds, story, chains, cities, inspected } = bundle;
  const { closures, improved, inspected: visits, cities: towns } = DISCOVER.street;
  const shown = FEED_ORDER.flatMap((slug) => preview(bundle, slug));
  const located = shown.some((p) => p.location);

  return (
    <article className={lists.page}>
      <ListHeader title={FEEDS.title} lead={FEEDS.lead} />

      <Street label={DISCOVER.streetLabel}>
        <MiniShop
          href="/discover/recent-closures"
          name={closures.name}
          tone={FEED_TONES["recent-closures"]}
          count={feeds.counts.closures_30d}
          words={
            feeds.counts.closures_30d === null
              ? closures.plain
              : closures.count(feeds.counts.closures_in.map((j) => j.short_name))
          }
        />
        <MiniShop
          href="/discover/biggest-improvements"
          name={improved.name}
          tone={FEED_TONES["biggest-improvements"]}
          count={feeds.counts.improved_to_a_or_b_12m}
          words={improved.count}
        />
        <MiniShop
          href="/discover/recently-inspected"
          name={visits.name}
          tone={FEED_TONES["recently-inspected"]}
          count={inspected}
          words={inspected === null ? visits.plain : visits.count}
        />
        {cities.length > 0 && (
          <MiniShop href="#cities" name={towns.name} tone="NEW" count={cities.length} words={towns.count} />
        )}
      </Street>

      {story && <DataStory story={story} />}

      <div className={styles.lead} data-map={located || undefined}>
        <FeedPreview slug="recent-closures" bundle={bundle} now={now} />
        {located && <FeedMap label={FEEDS.mapAll} places={shown} className={styles.map} />}
      </div>

      <div className={styles.pair}>
        <FeedPreview slug="biggest-improvements" bundle={bundle} now={now} />
        <FeedPreview slug="recently-inspected" bundle={bundle} now={now} />
      </div>

      {chains && (
        <Section title={DISCOVER.chains}>
          <p className={lists.muted}>{DISCOVER.chainsAbout(chains.county)}</p>
          <ul className={styles.chains}>
            {chains.list.map((c) => (
              <li key={c.id}>
                <ChainCard chain={c} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {cities.length > 0 && (
        <div id="cities" className={styles.anchor}>
          <Section title={DISCOVER.cities} look="band">
            <p className={lists.muted}>{DISCOVER.citiesAbout}</p>
            <ul className={styles.cities}>
              {cities.slice(0, CITIES_SHOWN).map((c) => (
                <li key={c.key}>
                  <CityRow city={c} />
                </li>
              ))}
            </ul>
            {cities.length > CITIES_SHOWN && (
              <>
                <h3 className={styles.more}>{DISCOVER.moreCities}</h3>
                <ul className={styles.pills}>
                  {cities.slice(CITIES_SHOWN).map((c) => (
                    <li key={c.key}>
                      <Link href={`/areas/city/${c.key}`}>{c.name}</Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>
        </div>
      )}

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
      <p className={lists.muted}>
        {count && <span className={lists.count}>{count}</span>} {about}
      </p>
      {items.length > 0 ? (
        <>
          <FeedRows slug={slug} items={items} now={now} />
          <Link href={`/discover/${slug}`} className={lists.seeAll} aria-label={`${FEEDS.seeAll} ${title.toLowerCase()}`}>
            {FEEDS.seeAll}
            <ChevronIcon size={16} />
          </Link>
        </>
      ) : (
        <p className={lists.muted}>{FEEDS.empty}</p>
      )}
    </Section>
  );
}

/** The chain's name on a black band, like the board over its door, and how its locations rate. */
function ChainCard({ chain }: { chain: ChainSummary }) {
  // Letters count permits, and a store can have several
  const rated = LETTERS.reduce((sum, t) => sum + (chain.tier_counts[t] ?? 0), 0);
  return (
    <Link href={`/chains/${chain.id}`} className={styles.chain}>
      <span className={styles.board}>
        <span>{chain.name}</span>
      </span>
      <div className={styles.facts}>
        <TierBar counts={chain.tier_counts} />
        <span className={styles.share}>
          {chainShare(chain.tier_counts.A ?? 0, rated, chain.permits > chain.locations ? "counters" : "")}
        </span>
        <span className={styles.size}>{locationsCount(chain.locations)}</span>
      </div>
    </Link>
  );
}

function CityRow({ city }: { city: City }) {
  return (
    <Link href={`/areas/city/${city.key}`} className={styles.city}>
      <span className={styles.name}>{city.name}</span>
      <span className={styles.size}>{placesCount(city.places)}</span>
      <TierBar counts={city.counts} />
      <span className={styles.share}>{city.rated > 0 && chainShare(city.counts.A ?? 0, city.rated)}</span>
    </Link>
  );
}
