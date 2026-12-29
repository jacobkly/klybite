import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ExploreMenu } from "@/components/ExploreMenu";
import { SiteHeader } from "@/components/SiteHeader";
import { ShopWindow } from "@/components/home/ShopWindow";
import { loadHome, type HomeData } from "@/components/home/home-data";
import { ChevronIcon } from "@/components/icons";
import { PlaceRow } from "@/components/place/PlaceRow";
import { ListRow } from "@/components/place/StoreRow";
import { TierBadge } from "@/components/rating/TierBadge";
import { api } from "@/lib/api-server";
import { SITE_URL } from "@/lib/config";
import { ABOUT, FEEDS, HOME, SEO, attributionLine, coversLine, placeCount, redPoints, staleBanner, tierWords } from "@/lib/copy";
import { countyNames, lastUpdated, staleCounties } from "@/lib/jurisdiction";
import { feedNote, type FeedSlug } from "@/lib/lists";
import type { Jurisdiction, Tier } from "@/lib/types";
import styles from "./home.module.css";

// Render per request so a build never needs the API. The API reads are still cached for five minutes.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: `${SEO.home} · Klybite` },
  alternates: { canonical: "/" },
};

// Tells search engines what to call the site next to its results.
const SITE = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Klybite",
  alternateName: "klybite.com",
  url: `${SITE_URL}/`,
  description: SEO.description,
});

/**
 * The front page at every width: search beside a drawn shop window, then what changed lately, the
 * way into the live map, and what the letters mean. Search and links work even if the API is down.
 */
export default async function HomePage() {
  const now = new Date();
  const { counties, signs, inspected, closed, picture, counts } = await loadHome(api, now);
  const stale = staleCounties(counties);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SITE }} />
      <SiteHeader current="home" />
      <main id="main" className={styles.home}>
        <section className={styles.hero}>
          <div>
            <h1 className={styles.title}>{HOME.title}</h1>
            <p className={styles.lede}>{HOME.lede}</p>
            <Search />
          </div>
          <ShopWindow places={signs} now={now.getTime()} />
        </section>

        {inspected.length + closed.length > 0 && (
          <div className={styles.news}>
            {inspected.length > 0 && (
              <Feed slug="recently-inspected" title={HOME.inspected}>
                {stale.length > 0 && <p className={styles.stale}>{staleBanner(stale)}</p>}
                <ul>
                  {inspected.map((p) => (
                    <li key={p.id}>
                      <ListRow place={p} now={now} withCity extra={feedNote("recently-inspected", p)} />
                    </li>
                  ))}
                </ul>
              </Feed>
            )}
            {closed.length > 0 && (
              <Feed slug="recent-closures" title={HOME.closed} dark>
                <ul>
                  {/* The heading and the date already say it's closed, so the rows leave out the tag */}
                  {closed.map((p) => (
                    <li key={p.id}>
                      <PlaceRow
                        place={{ ...p, closed_on: null }}
                        now={now}
                        withCity
                        extra={feedNote("recent-closures", p)}
                      />
                    </li>
                  ))}
                </ul>
              </Feed>
            )}
          </div>
        )}

        <section aria-labelledby="map-title">
          <div className={styles.intro}>
            <h2 id="map-title">{HOME.mapTitle}</h2>
            <p>{HOME.mapNote}</p>
          </div>
          <MapPicture pins={picture} />
          <ExploreMenu without={["/discover/recently-inspected", "/discover/recent-closures"]} />
        </section>

        <section aria-labelledby="letters-title">
          <div className={styles.intro}>
            <h2 id="letters-title">{HOME.lettersTitle}</h2>
            <p>{HOME.lettersNote}</p>
          </div>
          <Letters counts={counts} />
          <ul className={styles.rules}>
            {ABOUT.how.rules.map(({ title, body }) => (
              <li key={title}>{body}</li>
            ))}
          </ul>
          <Link href="/about" className={styles.more}>
            {ABOUT.how.title}
            <ChevronIcon size={16} />
          </Link>
        </section>
      </main>
      <Sources counties={counties} />
    </>
  );
}

/** A plain GET form, so search works before the script loads. */
function Search() {
  return (
    <form role="search" action="/map" method="get" className={styles.search}>
      <label htmlFor="home-q" className="visually-hidden">
        {HOME.searchLabel}
      </label>
      <input
        id="home-q"
        type="search"
        name="q"
        placeholder={HOME.searchPlaceholder}
        enterKeyHint="search"
        autoComplete="off"
      />
      <button type="submit">{HOME.search}</button>
    </form>
  );
}

function Feed({
  slug,
  title,
  dark = false,
  children,
}: {
  slug: FeedSlug;
  title: string;
  dark?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={slug} className={dark ? styles.closed : undefined}>
      <h2 id={slug}>{title}</h2>
      <p className={styles.about}>{FEEDS[slug].about}</p>
      <div className={styles.rows}>{children}</div>
      <Link
        href={`/discover/${slug}`}
        className={styles.more}
        aria-label={`${FEEDS.seeAll} ${FEEDS[slug].title.toLowerCase()}`}
      >
        {FEEDS.seeAll}
        <ChevronIcon size={16} />
      </Link>
    </section>
  );
}

/** A still picture of the map with real letters on it. The live map only loads on its own page. */
function MapPicture({ pins }: { pins: HomeData["picture"] }) {
  return (
    <div className={styles.map}>
      {/* The button is the way in for keyboards and screen readers. This is the tap anywhere. */}
      <Link href="/map" className={styles.picture} tabIndex={-1} aria-hidden="true">
        <span className={styles.land}>
          {/* Already sized and compressed, so there's nothing for next/image to do */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/home-map-landscape.webp" alt="" width={1600} height={1000} loading="lazy" decoding="async" />
          {pins.map((p) => (
            <span key={p.id} className={styles.pin} data-tier={p.tier} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
              {p.tier === "NEW" ? <span className={styles.dash} /> : p.tier}
            </span>
          ))}
        </span>
      </Link>
      <Link href="/map" className={styles.openMap}>
        {HOME.openMap}
      </Link>
      <p className={styles.credit}>
        <a href="https://openfreemap.org" target="_blank" rel="noopener">
          OpenFreeMap
        </a>{" "}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">
          © OpenMapTiles
        </a>{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          © OpenStreetMap
        </a>
      </p>
    </div>
  );
}

const LETTERS: { tier: Tier; rule: string }[] = [
  ...ABOUT.letters.cutoffs.map(({ tier, points }) => ({ tier, rule: redPoints(points) })),
  { tier: "NEW", rule: HOME.newRule },
];

/** Every letter with its rule, and how many places on the map have it. */
function Letters({ counts }: { counts: HomeData["counts"] }) {
  const most = Math.max(1, ...LETTERS.map(({ tier }) => counts?.[tier] ?? 0));
  return (
    <ul className={styles.letters}>
      {LETTERS.map(({ tier, rule }) => {
        const n = counts?.[tier] ?? 0;
        return (
          <li key={tier}>
            <TierBadge tier={tier} size="hero" />
            <p className={styles.words}>{tierWords(tier)}</p>
            <p className={styles.rule}>{rule}</p>
            {counts && (
              <p className={`${styles.count} num`}>
                <span className={styles.bar} data-tier={tier} style={{ width: `calc((100% - 8rem) * ${(n / most).toFixed(4)})` }} />
                <span className={styles.number}>{placeCount(n)}</span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Sources({ counties }: { counties: Jurisdiction[] }) {
  const names = countyNames(counties);
  return (
    <section aria-label={ABOUT.sources.title} className={styles.foot}>
      <div>
        <p>
          {[coversLine(names), `${attributionLine(lastUpdated(counties), names)}.`].filter(Boolean).join(" ")}
        </p>
        <p>{ABOUT.notOfficial}</p>
      </div>
      <ul>
        {counties
          .flatMap((j) => j.sources)
          .map((s) => (
            <li key={s.slug}>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.attribution_text}
                </a>
              ) : (
                s.attribution_text
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}
