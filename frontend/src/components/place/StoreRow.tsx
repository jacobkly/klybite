import Link from "next/link";
import { officialShort, ratingSentence, storeMix } from "@/lib/copy";
import { displayName, formatDistance } from "@/lib/format";
import { mixOf } from "@/lib/map-data";
import { ratingFromSummary } from "@/lib/place";
import { counterLabel, countersCount, fullName, isStore, permitsOf } from "@/lib/stores";
import type { StoreSummary, Tier } from "@/lib/types";
import { ChevronIcon } from "../icons";
import { RingSign } from "../map/RingSign";
import { ClosedTag } from "../rating/Closure";
import { TierBadge } from "../rating/TierBadge";
import { PlaceRow, type RowPlace, type RowProps, whereLine } from "./PlaceRow";
import rows from "./PlaceRow.module.css";
import styles from "./StoreRow.module.css";

/** A place in a list: a row with its letter, or a store that opens to show its counters. */
export function ListRow(props: RowProps) {
  const { place } = props;
  return isStore(place) ? <StoreRow {...props} place={place} /> : <PlaceRow {...props} />;
}

/**
 * A store whose counters each have a permit. It has no letter of its own, so it shows a ring with
 * the mix, like on the map, and opens in place. It's a plain <details>, so it works without JavaScript.
 */
function StoreRow({ place, now, withCity = false, extra }: RowProps & { place: RowPlace & StoreSummary }) {
  const closed = new Set(place.closed_counters);
  const permits = permitsOf(place);
  const mix = mixOf(permits.map((p) => ({ tier: p.klybite.tier as Tier })));
  const distance = formatDistance(place.distance_m);
  const where = whereLine(place, withCity);
  const shut = place.counters.filter((c) => closed.has(c.id));

  return (
    <details className={styles.store}>
      <summary className={rows.row}>
        <RingSign mix={mix} count={permits.length} className={styles.ring} />
        <span className={rows.body}>
          <span className={rows.name}>{displayName(place)}</span>
          {shut.length > 0 && (
            <span className={styles.shut}>
              <ClosedTag /> {shut.map(counterLabel).join(", ")}
            </span>
          )}
          <span className={rows.meta}>
            <span>
              {countersCount(place.counters, place.all_counters)}, {storeMix(mix)}
            </span>
            {where && <span>{where}</span>}
          </span>
          {extra && <span className={rows.extra}>{extra}</span>}
        </span>
        {distance && <span className={`${rows.distance} num`}>{distance}</span>}
        <ChevronIcon size={18} className={styles.chevron} />
      </summary>
      <CounterList permits={permits} closed={closed} now={now} />
    </details>
  );
}

/** A store's counters, each a link to its own page. `current` is the one whose page this is. */
export function CounterList({
  permits,
  closed,
  current,
  now,
}: {
  permits: readonly RowPlace[];
  closed?: ReadonlySet<string>;
  current?: string;
  now?: Date;
}) {
  return (
    <ul className={styles.counters}>
      {permits.map((p) => (
        <li key={p.id}>
          <CounterRow place={closed?.has(p.id) ? { ...p, recently_closed: true } : p} here={p.id === current} now={now} />
        </li>
      ))}
    </ul>
  );
}

function CounterRow({ place, here, now }: { place: RowPlace; here: boolean; now?: Date }) {
  const r = ratingFromSummary(place);
  const own = place.counters?.find((c) => c.id === place.id);
  const official = officialShort(r.nativeLabel, r.nativeRank);
  return (
    <Link
      href={`/p/${place.id}`}
      className={styles.counter}
      aria-label={ratingSentence({ name: fullName(place), ...r, now })}
      aria-current={here ? "page" : undefined}
    >
      <TierBadge tier={r.tier} size="row" />
      <span className={rows.body}>
        <span className={styles.name}>{own ? counterLabel(own) : fullName(place)}</span>
        {r.recentlyClosed && <ClosedTag />}
        {official && <span className={rows.meta}>{official}</span>}
      </span>
    </Link>
  );
}
