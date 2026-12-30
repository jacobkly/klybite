import Link from "next/link";
import {
  ACTIONS,
  FOOD_TRUCK_NO_LOCATION,
  NO_LOCATION,
  PLACE,
  STORE,
  allInChain,
  allInCity,
  allInZip,
  attributionLine,
  chainRank,
  countersHere,
  nearbyLine,
  officialRecord,
  recordCount,
  staleBanner,
  yearChange,
} from "@/lib/copy";
import { shareUrl } from "@/lib/share";
import {
  areaSlug,
  cityLine,
  displayName,
  formatAddress,
  formatDistance,
  formatMonth,
  seatingLabel,
  typeLabel,
} from "@/lib/format";
import { mapsLinks } from "@/lib/directions";
import { chainHref } from "@/lib/lists";
import { ratingFromPlace, tierSpans } from "@/lib/place";
import type { PlaceBundle } from "@/lib/place-data";
import { countersCount, fullName, isStore, permitsOf } from "@/lib/stores";
import type { Place, Tier } from "@/lib/types";
import { Directions } from "../actions/Directions";
import { ShareButton } from "../actions/ShareButton";
import actions from "../actions/actions.module.css";
import { ExternalIcon, InfoIcon, PinIcon } from "../icons";
import { ClosureBanner } from "../rating/Closure";
import { ShortHistoryNote } from "../rating/ShortHistoryNote";
import { Sign } from "../rating/Sign";
import { TierBadge } from "../rating/TierBadge";
import { UnlistedNote } from "../rating/UnlistedNote";
import { History } from "./History";
import { CounterList, ListRow } from "./StoreRow";
import { TierMix } from "./TierMix";
import { ViewSwitch } from "./ViewSwitch";
import styles from "./place.module.css";

type Props = {
  bundle: PlaceBundle;
  now?: Date;
  /** Beside the map, which has its own view switch. The layout itself follows the room it gets. */
  condensed?: boolean;
};

/**
 * The full place page (S5), in three parts: the rating as a sign, what inspectors found, and
 * what's nearby. A closure comes before all of it.
 */
export function PlaceView({ bundle, now, condensed = false }: Props) {
  const { place, inspections, closedOn, attribution } = bundle;
  const rating = ratingFromPlace(place);
  // It may not be there any more, so don't send anyone
  const maps = rating.unlisted ? null : mapsLinks(place);
  const name = displayName(place);
  const onRecord = recordCount(place.counts.inspections, place.first_inspection_date);

  return (
    <article className={styles.page} data-condensed={condensed || undefined}>
      <div className={styles.top}>
        {rating.recentlyClosed && <ClosureBanner closedOn={closedOn} officialUrl={place.links.official ?? null} />}
        {rating.unlisted && <UnlistedNote county={rating.county} />}
        {rating.shortHistory && !rating.unlisted && <ShortHistoryNote county={rating.county} />}
        {place.source.stale && (
          <p role="status" className={styles.stale}>
            <InfoIcon size={20} />
            {staleBanner([rating.county])}
          </p>
        )}
        {/* An unlisted place isn't on the map */}
        {!condensed && !rating.unlisted && <ViewSwitch id={place.id} current="page" />}

        <div className={styles.stand} data-tier={rating.tier}>
          <Header place={place} name={name} />
          <section aria-label="Rating" className={styles.sign}>
            <Sign rating={rating} hung reason now={now} />
          </section>
          <div role="group" aria-label="Actions" className={`${actions.actions} ${actions.row} ${styles.actions}`}>
            {maps && <Directions links={maps} />}
            <ShareButton url={shareUrl(place.id)} title={fullName(place)} />
            {place.links.official && (
              <a href={place.links.official} target="_blank" rel="noopener noreferrer" className={actions.action}>
                <ExternalIcon />
                {ACTIONS.official}
              </a>
            )}
          </div>
        </div>
      </div>

      <section aria-labelledby="place-found" className={styles.part}>
        <div className={styles.intro}>
          <h2 id="place-found" className={styles.partTitle}>
            {PLACE.found}
          </h2>
          {onRecord && (
            <p className={styles.soft}>
              {PLACE.ownWords} {onRecord}
            </p>
          )}
          <RatingOverTime trend={place.trend} />
        </div>
        <div>
          <History placeId={place.id} county={rating.county} initial={inspections} />
        </div>
      </section>

      <Counters place={place} now={now} />
      <Nearby bundle={bundle} now={now} />

      <footer className={styles.source}>
        <h2 className={styles.sourceTitle}>{PLACE.source}</h2>
        <div className={styles.sourceText}>
          <p className={styles.updated}>{attributionLine(place.source.last_source_data_at, [rating.county])}</p>
          <p>{attribution}</p>
          <p className={styles.sourceLinks}>
            {place.links.official && (
              <a href={place.links.official} target="_blank" rel="noopener noreferrer">
                {officialRecord(rating.county)}
              </a>
            )}
            {place.source.url && (
              <a href={place.source.url} target="_blank" rel="noopener noreferrer">
                {hostOf(place.source.url)}
              </a>
            )}
            <Link href="/about">{PLACE.howRated}</Link>
            <Link href={`/p/${place.id}/report`}>{ACTIONS.report}</Link>
          </p>
        </div>
      </footer>
    </article>
  );
}

function Header({ place, name }: { place: Place; name: string }) {
  const street = formatAddress(place.address.line1);
  const city = cityLine(place.address);
  const note = place.location ? null : place.type === "food_truck" ? FOOD_TRUCK_NO_LOCATION : NO_LOCATION;
  // The note already says it's a food truck
  const type = note === FOOD_TRUCK_NO_LOCATION ? null : typeLabel(place.type);
  // A counter named "Grocery" doesn't need its type under it
  const counter = place.counter?.toLowerCase();
  const meta = [type, seatingLabel(place.seating)].filter((m) => m && m.toLowerCase() !== counter);

  return (
    <header className={styles.header}>
      <h1 className={styles.name}>{name}</h1>
      {place.counter && <p className={styles.counter}>{place.counter}</p>}
      {(street || city) && (
        <address className={styles.address}>
          {street && <span>{street}</span>}
          {city && <span>{city}</span>}
        </address>
      )}
      {meta.length > 0 && <p>{meta.join(" · ")}</p>}
      {note && (
        <p className={styles.note}>
          <PinIcon size={18} />
          {note}
        </p>
      )}
    </header>
  );
}

/** Each letter it has had, newest first, and which way its red points are going. */
function RatingOverTime({ trend }: { trend: Place["trend"] | undefined }) {
  const spans = tierSpans(trend?.history);
  if (spans.length === 0) return null;
  const change = yearChange(trend?.direction);
  return (
    <section aria-labelledby="place-over-time" className={styles.overTime}>
      <h3 id="place-over-time" className={styles.overTimeTitle}>
        {PLACE.overTime}
      </h3>
      <ol className={styles.spans}>
        {spans.map((s) => (
          <li key={s.from}>
            <TierBadge tier={s.tier} size="row" />
            <span>{monthSpan(s.from, s.to)}</span>
          </li>
        ))}
      </ol>
      {change && <p className={styles.soft}>{change}</p>}
    </section>
  );
}

/** How many counters show before the rest fold away. Lumen Field has 88. */
const COUNTERS_SHOWN = 8;

/** The other counters of the same store, with this one first. */
function Counters({ place, now }: { place: Place; now?: Date }) {
  if (!isStore(place)) return null;
  const all = permitsOf(place);
  const permits = [...all.filter((p) => p.id === place.id), ...all.filter((p) => p.id !== place.id)];
  const rest = permits.slice(COUNTERS_SHOWN);

  return (
    <section aria-labelledby="place-counters" className={styles.part}>
      <div className={styles.intro}>
        <h2 id="place-counters" className={styles.partTitle}>
          {countersHere(countersCount(place.counters))}
        </h2>
        <p className={styles.soft}>{STORE.about}</p>
      </div>
      <div>
        <CounterList permits={permits.slice(0, COUNTERS_SHOWN)} current={place.id} now={now} />
        {rest.length > 0 && (
          <details className={styles.rest}>
            <summary>
              <span>{STORE.more}</span>
              <span>{STORE.fewer}</span>
            </summary>
            <CounterList permits={rest} now={now} />
          </details>
        )}
      </div>
    </section>
  );
}

/**
 * One list: the closest places of any kind. It works for every rating, and the letters show which
 * ones do better. The ZIP, city and chain pages hold the rest, so they only get a link.
 */
function Nearby({ bundle, now }: { bundle: PlaceBundle; now?: Date }) {
  const { place, nearby, area } = bundle;
  const context = place.local_context;
  const { zip, city } = place.area;
  const { chain } = place;
  const here = context || nearby.length > 0;
  if (!here && !zip && !city && !chain) return null;

  return (
    <section aria-labelledby="place-nearby" className={styles.part}>
      <div className={styles.intro}>
        <h2 id="place-nearby" className={styles.partTitle}>
          {here ? PLACE.nearby : PLACE.more}
        </h2>
        {context && (
          <p className={styles.soft}>
            {context.enough_data
              ? nearbyLine(context.rated, context.tier_counts.A ?? 0, formatDistance(context.radius_m)!)
              : PLACE.tooFewNearby}
          </p>
        )}
      </div>
      <div className={styles.around}>
        {context?.enough_data && <TierMix counts={context.tier_counts as Partial<Record<Tier, number>>} />}
        {nearby.length > 0 && (
          <ul>
            {nearby.map((p) => (
              <li key={p.id}>
                <ListRow place={p} now={now} />
              </li>
            ))}
          </ul>
        )}
        <ul className={styles.more}>
          {chain && (
            <li>
              <Link href={chainHref(chain.id, { sort: "best", page: 1, county: place.jurisdiction.slug })}>
                {allInChain(chain.locations, chain.name)}
              </Link>
              {typeof chain.rank === "number" && <span>{chainRank(chain.rank, chain.rated_locations)}</span>}
            </li>
          )}
          {zip && (
            <li>
              <Link href={`/areas/zip/${zip}`}>{allInZip(area?.places ?? null, zip)}</Link>
            </li>
          )}
          {city && (
            <li>
              <Link href={`/areas/city/${areaSlug(city)}`}>{allInCity(city)}</Link>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}

/** "Since Apr 2025", "Mar 2024 to Apr 2025", or just "Nov 2026" when it changed twice in a month. */
function monthSpan(from: string, to: string | null): string | null {
  const start = formatMonth(from);
  if (!to) return `Since ${start}`;
  const end = formatMonth(to);
  return start === end ? start : `${start} to ${end}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
