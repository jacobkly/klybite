import Link from "next/link";
import {
  ACTIONS,
  FOOD_TRUCK_NO_LOCATION,
  NO_LOCATION,
  attributionLine,
  isLetter,
  officialRecord,
  staleBanner,
} from "@/lib/copy";
import { shareUrl } from "@/lib/share";
import {
  areaSlug,
  cityLine,
  displayName,
  formatAddress,
  formatMonth,
  redPoints,
  seatingLabel,
  typeLabel,
} from "@/lib/format";
import { mapsLinks } from "@/lib/directions";
import { chainHref } from "@/lib/lists";
import { ratingFromPlace, tierSpans } from "@/lib/place";
import type { PlaceBundle } from "@/lib/place-data";
import type { Tier } from "@/lib/types";
import { Directions } from "../actions/Directions";
import { ShareButton } from "../actions/ShareButton";
import actions from "../actions/actions.module.css";
import { ExternalIcon, InfoIcon, PinIcon } from "../icons";
import { ClosureBanner } from "../rating/Closure";
import { Rating } from "../rating/Rating";
import { TierBadge } from "../rating/TierBadge";
import { UnlistedNote } from "../rating/UnlistedNote";
import { Block } from "./Block";
import { History } from "./History";
import { LocalContext } from "./LocalContext";
import { PlaceRow } from "./PlaceRow";
import { TierMix } from "./TierMix";
import { ViewSwitch } from "./ViewSwitch";
import styles from "./place.module.css";

type Props = {
  bundle: PlaceBundle;
  now?: Date;
  /** One column, for the split view beside the map. The split has its own view switch. */
  condensed?: boolean;
};

/**
 * The full place page (S5). Closure first, then who and where, then the rating and what to do
 * next, then the evidence.
 */
export function PlaceView({ bundle, now, condensed = false }: Props) {
  const { place, inspections, nearby, similar, area, closedOn, attribution } = bundle;
  const rating = ratingFromPlace(place);
  // It may not be there any more, so don't send anyone
  const maps = rating.unlisted ? null : mapsLinks(place);
  const name = displayName(place);
  const nearbyIds = new Set(nearby.map((p) => p.id));
  const better = (similar?.better_nearby ?? []).slice(0, 3);
  const alike = (similar?.same_type_nearby ?? []).filter((p) => !nearbyIds.has(p.id)).slice(0, 3);

  return (
    <article className={styles.page} data-condensed={condensed || undefined}>
      {rating.recentlyClosed && (
        <div className={styles.banner}>
          <ClosureBanner closedOn={closedOn} officialUrl={place.links.official ?? null} />
        </div>
      )}
      {rating.unlisted && <UnlistedNote county={rating.county} />}
      {/* After the closure banner, which always comes first. An unlisted place isn't on the map. */}
      {!condensed && !rating.unlisted && <ViewSwitch id={place.id} current="page" />}
      {place.source.stale && (
        <p role="status" className={styles.stale}>
          <InfoIcon size={16} />
          {staleBanner([rating.county])}
        </p>
      )}

      <div className={styles.layout}>
        <div className={styles.main}>
          <Header bundle={bundle} name={name} />

          <section aria-label="Rating" className={styles.ratingBlock}>
            {isLetter(rating.tier) && (
              <span className={styles.ghost} data-tier={rating.tier} aria-hidden="true">
                {rating.tier}
              </span>
            )}
            <Rating rating={rating} variant="hero" now={now} />
          </section>

          <div role="group" aria-label="Actions" className={`${actions.actions} ${actions.row}`}>
            {maps && <Directions links={maps} />}
            <ShareButton url={shareUrl(place.id)} title={name} />
            {place.links.official && (
              <a href={place.links.official} target="_blank" rel="noopener noreferrer" className={actions.action}>
                <ExternalIcon />
                {ACTIONS.official}
              </a>
            )}
          </div>

          <div className={styles.history}>
            <Block title="Inspection history" wide>
              <History placeId={place.id} county={rating.county} initial={inspections} />
            </Block>
          </div>
        </div>

        <div className={styles.side}>
          {place.local_context && (
            <div className={styles.context}>
              <Block title="Around this place">
                <LocalContext context={place.local_context} metric={rating.metric} />
              </Block>
            </div>
          )}

          <RatingOverTime history={place.trend?.history} />

          {place.chain && (
            <Block title={`${place.chain.name} locations`}>
              {place.chain.rank !== null && place.chain.rank !== undefined && (
                <p className={styles.lead}>
                  Ranks {place.chain.rank} of {place.chain.rated_locations} rated locations.
                </p>
              )}
              <dl className={styles.compare}>
                {place.chain.avg_metric !== null && (
                  <div>
                    <dt>Chain average:</dt> <dd>{redPoints(place.chain.avg_metric)}</dd>
                  </div>
                )}
                {rating.metric !== null && (
                  <div>
                    <dt>This location:</dt> <dd>{redPoints(rating.metric)}</dd>
                  </div>
                )}
              </dl>
              <Link
                href={chainHref(place.chain.id, { sort: "best", page: 1, county: place.jurisdiction.slug })}
                className={styles.more}
              >
                See all {place.chain.locations} locations
              </Link>
            </Block>
          )}

          {(place.area.zip || place.area.city) && (
            <Block title="The area">
              {area && (
                <>
                  <p className={styles.lead}>
                    ZIP {area.name} has <span className="num">{area.places.toLocaleString("en-US")}</span>{" "}
                    {area.places === 1 ? "place" : "places"}.
                  </p>
                  <TierMix counts={area.tier_counts as Partial<Record<Tier, number>>} />
                  <dl className={styles.compare}>
                    {area.avg_metric !== null && (
                      <div>
                        <dt>Average here:</dt> <dd>{redPoints(area.avg_metric)}</dd>
                      </div>
                    )}
                    {area.jurisdiction_avg_metric !== null && (
                      <div>
                        <dt>{area.jurisdictions[0]!.short_name}:</dt>{" "}
                        <dd>{redPoints(area.jurisdiction_avg_metric)}</dd>
                      </div>
                    )}
                  </dl>
                </>
              )}
              <p className={styles.areaLinks}>
                {place.area.zip && <Link href={`/areas/zip/${place.area.zip}`}>ZIP {place.area.zip}</Link>}
                {place.area.city && (
                  <Link href={`/areas/city/${areaSlug(place.area.city)}`}>{place.area.city}</Link>
                )}
              </p>
            </Block>
          )}

          {better.length > 0 && (
            <Block title="Better rated nearby">
              <ul>
                {better.map((p) => (
                  <li key={p.id}>
                    <PlaceRow place={p} now={now} />
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {alike.length > 0 && (
            <Block title="Similar places nearby">
              <ul>
                {alike.map((p) => (
                  <li key={p.id}>
                    <PlaceRow place={p} now={now} />
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </div>
      </div>

      {nearby.length > 0 && (
        <Block title="Food nearby" wide>
          <ul className={styles.nearby}>
            {nearby.map((p) => (
              <li key={p.id}>
                <PlaceRow place={p} now={now} />
              </li>
            ))}
          </ul>
        </Block>
      )}

      <footer className={styles.source}>
        <p className={styles.updated}>{attributionLine(place.source.last_source_data_at, [rating.county])}</p>
        <p>{attribution}</p>
        <p className={styles.sourceLinks}>
          {place.source.url && (
            <a href={place.source.url} target="_blank" rel="noopener noreferrer">
              {hostOf(place.source.url)}
            </a>
          )}
          {place.links.official && (
            <a href={place.links.official} target="_blank" rel="noopener noreferrer">
              {officialRecord(rating.county)}
            </a>
          )}
          <Link href="/about">How Klybite rates places</Link>
          <Link href={`/p/${place.id}/report`}>{ACTIONS.report}</Link>
        </p>
      </footer>
    </article>
  );
}

function Header({ bundle, name }: { bundle: PlaceBundle; name: string }) {
  const { place } = bundle;
  const meta = [typeLabel(place.type), seatingLabel(place.seating)].filter(Boolean);
  const street = formatAddress(place.address.line1);
  const city = cityLine(place.address);
  const note = place.location ? null : place.type === "food_truck" ? FOOD_TRUCK_NO_LOCATION : NO_LOCATION;

  return (
    <header className={styles.header}>
      <h1 className={styles.name}>{name}</h1>
      {meta.length > 0 && <p className={styles.meta}>{meta.join(" · ")}</p>}
      <address className={styles.address}>
        {street && <span>{street}</span>}
        {city && <span>{city}</span>}
      </address>
      {note && (
        <p className={styles.note}>
          <PinIcon size={14} />
          {note}
        </p>
      )}
    </header>
  );
}

function RatingOverTime({ history }: { history: { as_of: string; tier: string }[] | null | undefined }) {
  const spans = tierSpans(history);
  if (spans.length === 0) return null;
  return (
    <Block title="Rating over time">
      <ol className={styles.spans}>
        {spans.map((s) => (
          <li key={s.from}>
            <TierBadge tier={s.tier} size="row" />
            <span>
              {monthSpan(s.from, s.to)}
            </span>
          </li>
        ))}
      </ol>
    </Block>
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
