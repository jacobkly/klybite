"use client";

import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { MAP, closedRecently, lastInspectedLine, officialShort, resultCount, stackTitle } from "@/lib/copy";
import { displayName, formatAddress, typeLabel } from "@/lib/format";
import { MIX_KEYS, type Mix } from "@/lib/map-data";
import { ratingFromSummary } from "@/lib/place";
import type { Pin } from "@/lib/pins";
import { countersCount, isStore, permitsOf } from "@/lib/stores";
import type { StoreSummary } from "@/lib/types";
import { ChevronIcon, CloseIcon } from "../icons";
import { PlaceRow } from "../place/PlaceRow";
import { CounterList, ListRow } from "../place/StoreRow";
import rowStyles from "../place/PlaceRow.module.css";
import { ClosedTag } from "../rating/Closure";
import { Rating } from "../rating/Rating";
import { TierBadge } from "../rating/TierBadge";
import type { Hover } from "./live-map";
import styles from "./map.module.css";
import { mixTotal } from "./rings";
import { useSummary } from "./useSummary";

/** The small card for a tapped pin (S2): name, both ratings, last inspected. */
export function PinPreview({ pin, onClose, now }: { pin: Pin; onClose: () => void; now?: Date }) {
  const { state, place } = useSummary(pin.id);

  return (
    <section aria-label={MAP.selected} aria-busy={state === "loading"} className={`${styles.panel} ${styles.preview}`}>
      <button type="button" className={styles.close} aria-label={MAP.close} onClick={onClose}>
        <CloseIcon size={18} />
      </button>

      {state === "ok" ? (
        <>
          <h2 className={styles.name}>{displayName(place)}</h2>
          {place.counter && <p className={styles.counter}>{place.counter}</p>}
          <p className={styles.meta}>
            {[typeLabel(place.type), formatAddress(place.address.line1)].filter(Boolean).join(" · ")}
          </p>
          <Rating rating={ratingFromSummary({ ...place, recently_closed: pin.recentlyClosed })} now={now} />
          {lastInspectedLine(place.last_inspection_date) && (
            <p className={styles.meta}>{lastInspectedLine(place.last_inspection_date)}</p>
          )}
        </>
      ) : (
        <div className={styles.fallback}>
          <TierBadge tier={pin.tier} size="card" />
          {pin.recentlyClosed && <ClosedTag />}
          {state === "loading" ? (
            <span className={styles.skeleton} aria-label={MAP.loading} />
          ) : (
            <p className={styles.meta}>{MAP.missing}</p>
          )}
        </div>
      )}

      <Link href={`/p/${pin.id}`} className={styles.details}>
        {MAP.details}
        <ChevronIcon size={16} />
      </Link>
    </section>
  );
}

/** A quick look when the pointer rests on a pin or a ring. For a mouse only, a click says the same. */
export function HoverCard({ hover: { pin, mix, closed, x, y, lift, below } }: { hover: Hover }) {
  return (
    <div
      className={styles.hover}
      data-below={below || undefined}
      style={{ left: x, top: y, "--lift": `${lift}px` } as CSSProperties}
      aria-hidden="true"
    >
      {pin ? <PinGlance pin={pin} /> : mix && <RingGlance mix={mix} closed={closed} />}
    </div>
  );
}

function RingGlance({ mix, closed = 0 }: { mix: Mix; closed?: number }) {
  return (
    <span className={styles.hoverBody}>
      <span className={styles.hoverName}>{resultCount(mixTotal(mix))}</span>
      <span className={styles.hoverMix}>
        {MIX_KEYS.filter((k) => mix[k] > 0).map((k) => (
          <span key={k}>
            <TierBadge tier={k} size="row" />
            <span className="num">{mix[k].toLocaleString("en-US")}</span>
          </span>
        ))}
      </span>
      {closed > 0 && <span className={styles.hoverMeta}>{closedRecently(closed)}</span>}
    </span>
  );
}

function PinGlance({ pin }: { pin: Pin }) {
  const { state, place } = useSummary(pin.id);
  const official = place ? officialShort(place.native.label, place.native.rank) : null;

  return (
    <>
      <TierBadge tier={place ? ratingFromSummary(place).tier : pin.tier} size="row" />
      <span className={styles.hoverBody}>
        {state === "ok" ? (
          <>
            <span className={styles.hoverName}>{displayName(place)}</span>
            {place.counter && <span className={styles.hoverCounter}>{place.counter}</span>}
            {official && <span className={styles.hoverMeta}>{official}</span>}
          </>
        ) : state === "loading" ? (
          <span className={styles.skeleton} />
        ) : (
          <span className={styles.hoverMeta}>{typeLabel(pin.type) ?? MAP.missing}</span>
        )}
        {pin.recentlyClosed && <ClosedTag />}
      </span>
    </>
  );
}

const PAGE = 20;

/** The counters of a store that have a pin here, since the filters can hide some. */
function countersAt(store: StoreSummary, pins: readonly Pin[]) {
  const here = new Map(pins.map((p) => [p.id, p]));
  const counters = store.counters.filter((c) => here.has(c.id));
  return { counters, closed: new Set(counters.filter((c) => here.get(c.id)?.recentlyClosed).map((c) => c.id)) };
}

/**
 * Every place at one spot, like the 88 stands at Lumen Field. When they're all counters of one
 * store it goes by the store's name. The small maps beside lists use it
 * for a single place too, where it's just that place's row.
 */
export function StackPanel({ pins, onClose, now }: { pins: Pin[]; onClose: () => void; now?: Date }) {
  const [shown, setShown] = useState(PAGE);
  const first = useSummary(pins[0]?.id ?? null);
  const titleId = `stack-${pins[0]?.id ?? "none"}`;
  const single = pins.length === 1;
  const at = !single && first.place && isStore(first.place) ? countersAt(first.place, pins) : null;
  const store = at?.counters.length === pins.length ? first.place : null;

  return (
    <section
      aria-label={single ? MAP.selected : undefined}
      aria-labelledby={single ? undefined : titleId}
      data-single={single || undefined}
      className={`${styles.panel} ${styles.stack}`}
    >
      <button type="button" className={styles.close} aria-label={MAP.close} onClick={onClose}>
        <CloseIcon size={18} />
      </button>
      {!single && (
        <>
          <h2 id={titleId} className={styles.name}>
            {store ? displayName(store) : stackTitle(pins.length)}
          </h2>
          {first.place && (
            <p className={styles.meta}>
              {[store && at && countersCount(at.counters, first.place.counters), formatAddress(first.place.address.line1)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </>
      )}
      {store && at ? (
        <CounterList permits={permitsOf({ ...store, counters: at.counters }).slice(0, shown)} closed={at.closed} now={now} />
      ) : (
        <ul className={styles.stackList}>
          {/* The first one may be a store that covers the rest, so they wait for it */}
          {pins.slice(0, shown).map((p, i) =>
            first.state === "loading" ? (
              <li key={p.id}>
                <PinRow pin={p} loading />
              </li>
            ) : (
              <StackRow key={p.id} pin={p} at={i} pins={pins} now={now} />
            ),
          )}
        </ul>
      )}
      {shown < pins.length && (
        <button type="button" className={styles.more} onClick={() => setShown((s) => s + PAGE)}>
          {MAP.showMore}
        </button>
      )}
    </section>
  );
}

/** One place. A store with several counters here gets one row, in the place of the first of them. */
function StackRow({ pin, at, pins, now }: { pin: Pin; at: number; pins: readonly Pin[]; now?: Date }) {
  const { state, place } = useSummary(pin.id);
  if (state !== "ok") {
    return (
      <li>
        <PinRow pin={pin} loading={state === "loading"} />
      </li>
    );
  }
  const { counters, closed } = countersAt(place, pins);
  if (counters.length < 2) {
    return (
      <li>
        <PlaceRow place={{ ...place, recently_closed: pin.recentlyClosed }} now={now} />
      </li>
    );
  }
  if (pins.findIndex((p) => counters.some((c) => c.id === p.id)) < at) return null;
  return (
    <li>
      <ListRow place={{ ...place, counters, all_counters: place.counters, closed_counters: [...closed] }} now={now} />
    </li>
  );
}

/** What the pin alone can say, while the rest loads or when it can't. */
function PinRow({ pin, loading }: { pin: Pin; loading: boolean }) {
  return (
    <Link href={`/p/${pin.id}`} className={rowStyles.row} aria-busy={loading}>
      <TierBadge tier={pin.tier} size="row" />
      <span className={rowStyles.body}>
        {loading ? (
          <span className={styles.skeleton} aria-label={MAP.loading} />
        ) : (
          <span className={rowStyles.meta}>{typeLabel(pin.type) ?? MAP.missing}</span>
        )}
      </span>
      <ChevronIcon size={16} className={rowStyles.chevron} />
    </Link>
  );
}
