"use client";

import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { MAP, lastInspectedLine, officialShort, resultCount, stackTitle } from "@/lib/copy";
import { displayName, formatAddress, typeLabel } from "@/lib/format";
import { MIX_KEYS, type Mix } from "@/lib/map-data";
import { ratingFromSummary } from "@/lib/place";
import type { Pin } from "@/lib/pins";
import { ChevronIcon, CloseIcon } from "../icons";
import { PlaceRow } from "../place/PlaceRow";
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
export function HoverCard({ hover: { pin, mix, x, y, lift, below } }: { hover: Hover }) {
  return (
    <div
      className={styles.hover}
      data-below={below || undefined}
      style={{ left: x, top: y, "--lift": `${lift}px` } as CSSProperties}
      aria-hidden="true"
    >
      {pin ? <PinGlance pin={pin} /> : mix && <RingGlance mix={mix} />}
    </div>
  );
}

function RingGlance({ mix }: { mix: Mix }) {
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

/**
 * Every place at one spot, like the 88 stands at Lumen Field. The small maps beside lists use it
 * for a single place too, where it's just that place's row.
 */
export function StackPanel({ pins, onClose, now }: { pins: Pin[]; onClose: () => void; now?: Date }) {
  const [shown, setShown] = useState(PAGE);
  const first = useSummary(pins[0]?.id ?? null);
  const titleId = `stack-${pins[0]?.id ?? "none"}`;
  const single = pins.length === 1;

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
            {stackTitle(pins.length)}
          </h2>
          {first.place && <p className={styles.meta}>{formatAddress(first.place.address.line1)}</p>}
        </>
      )}
      <ul className={styles.stackList}>
        {pins.slice(0, shown).map((p) => (
          <li key={p.id}>
            <StackRow pin={p} now={now} />
          </li>
        ))}
      </ul>
      {shown < pins.length && (
        <button type="button" className={styles.more} onClick={() => setShown((s) => s + PAGE)}>
          {MAP.showMore}
        </button>
      )}
    </section>
  );
}

function StackRow({ pin, now }: { pin: Pin; now?: Date }) {
  const { state, place } = useSummary(pin.id);
  if (state === "ok") return <PlaceRow place={{ ...place, recently_closed: pin.recentlyClosed }} now={now} />;
  return (
    <Link href={`/p/${pin.id}`} className={rowStyles.row} aria-busy={state === "loading"}>
      <TierBadge tier={pin.tier} size="row" />
      <span className={rowStyles.body}>
        {state === "loading" ? (
          <span className={styles.skeleton} aria-label={MAP.loading} />
        ) : (
          <span className={rowStyles.meta}>{typeLabel(pin.type) ?? MAP.missing}</span>
        )}
      </span>
      <ChevronIcon size={16} className={rowStyles.chevron} />
    </Link>
  );
}
