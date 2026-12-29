"use client";

import Link from "next/link";
import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useEffect, useId, useMemo, useState } from "react";
import {
  AREA_KINDS,
  CLEAR_FILTERS,
  NO_FILTER_RESULTS,
  SEARCH,
  areaTitle,
  placesIn,
  resultCount,
  resultsFor,
  searchAreaOnly,
  searchEmpty,
} from "@/lib/copy";
import { placeAt } from "@/lib/place-link";
import { SEARCH_LIMIT, rankResults } from "@/lib/search";
import { type MaybeStore, permitsOf } from "@/lib/stores";
import type { AreaRef } from "@/lib/types";
import { MapIcon } from "../icons";
import { useOnline } from "../OfflineBanner";
import { ListRow } from "../place/StoreRow";
import { Sort } from "../search/Sort";
import find from "../search/search.module.css";
import type { Located } from "../search/useHere";
import type { MapSearch } from "./useMapSearch";
import styles from "./map.module.css";

/** The list's id, so search can send the arrow keys down into it. */
export const RESULTS_LIST = "map-results";
/** A search this old gets a line saying it's still going. */
const SLOW = 4000;
/** Rows in the loading shape. */
const SHAPES = [0, 1, 2, 3, 4, 5];

type Props = {
  search: MapSearch;
  /** What the map's filters let through. */
  places: MaybeStore[];
  /** The place whose pin is under the mouse. */
  active: string | null;
  /** Where the data is from and how fresh it is. */
  credit: string;
  located: Located;
  /** The pins to lift: a place's own, or every counter of a store. */
  onHover: (ids: readonly string[]) => void;
  /** A result or an area was opened, so the search is worth remembering. */
  onOpen: () => void;
  onRetry: () => void;
  onClearFilters: () => void;
  /** Up from the first row goes back to search. */
  onLeaveTop: () => void;
  /** The letter switches, between the count and the list. */
  children?: ReactNode;
};

/**
 * Search results (S3), beside the map on a desktop and over it on a phone. Hover or focus a row
 * and its pin lifts. Hover a pin and its row lights up. Sorting by distance happens here, on the
 * device, so a location never goes to the API.
 */
export function ResultsPanel({
  search,
  places,
  active,
  credit,
  located,
  onHover,
  onOpen,
  onRetry,
  onClearFilters,
  onLeaveTop,
  children,
}: Props) {
  const titleId = useId();
  const online = useOnline();
  const loading = search.status === "loading";
  const slow = useSlow(loading);
  const found = search.places.length > 0;
  const ranked = useMemo(() => rankResults(places, located.here), [places, located.here]);

  function onKeyDown(e: KeyboardEvent<HTMLOListElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    // A closed store keeps its counters out of the way
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>("li > a, summary")].filter(
      (el) => el.matches("summary") || !el.closest("details:not([open])"),
    );
    const at = links.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && at === 0) return onLeaveTop();
    links[e.key === "ArrowDown" ? Math.min(at + 1, links.length - 1) : at - 1]?.focus();
  }

  return (
    <section className={styles.results} aria-labelledby={titleId} aria-busy={loading}>
      <header>
        <h2 id={titleId} className={styles.resultsTitle}>
          {resultsFor(search.q)}
        </h2>
        <p role="status" className={styles.resultsCount}>
          {loading
            ? slow
              ? SEARCH.slow
              : SEARCH.searching
            : search.status === "ready"
              ? resultCount(places.length, search.places.length >= SEARCH_LIMIT)
              : null}
        </p>
      </header>

      {search.status === "error" && (
        <div role="alert" className={find.notice}>
          <p>{online ? search.error : SEARCH.offline}</p>
          <button type="button" className={find.button} onClick={onRetry}>
            {SEARCH.retry}
          </button>
        </div>
      )}

      {found && search.areas.length > 0 && (
        <ul aria-label={SEARCH.areas} className={find.areas}>
          {search.areas.map((a) => (
            <li key={areaHref(a)}>
              <Link href={areaHref(a)} className={find.area} onClick={onOpen}>
                <MapIcon size={18} />
                <span className={find.areaName}>{a.name}</span>
                <span className={find.areaKind}>{a.district ?? AREA_KINDS[a.kind]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {found && children}

      {loading && !found && (
        <div aria-hidden="true" className={find.shapes}>
          {SHAPES.map((i) => (
            <span key={i} />
          ))}
        </div>
      )}

      {ranked.length > 0 && (
        <div>
          <Sort {...located} />
          <ol
            id={RESULTS_LIST}
            className={styles.resultsList}
            aria-labelledby={titleId}
            onKeyDown={onKeyDown}
            onClick={onOpen}
          >
            {ranked.map((p) => {
              const ids = permitsOf(p).map((c) => c.id);
              const lift = (e: SyntheticEvent) => {
                const one = placeAt(e.target);
                onHover(one ? [one] : ids);
              };
              return (
                <li
                  key={p.id}
                  data-active={(active !== null && ids.includes(active)) || undefined}
                  onMouseOver={lift}
                  onMouseLeave={() => onHover([])}
                  onFocus={lift}
                  onBlur={() => onHover([])}
                >
                  <ListRow place={p} withCity />
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {search.status === "ready" && !found && (
        <div className={find.empty}>
          <p>{search.areas.length > 0 ? searchAreaOnly(search.q) : searchEmpty(search.q)}</p>
          {search.areas.length > 0 && (
            <div className={find.emptyLinks}>
              {search.areas.map((a, i) => (
                <Link
                  key={areaHref(a)}
                  href={areaHref(a)}
                  className={i === 0 ? find.primary : find.button}
                  onClick={onOpen}
                >
                  {placesIn(areaTitle(a.kind, a.name))}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {found && places.length === 0 && !loading && (
        <div className={find.empty}>
          <p>{NO_FILTER_RESULTS}</p>
          <button type="button" className={find.primary} onClick={onClearFilters}>
            {CLEAR_FILTERS}
          </button>
        </div>
      )}

      {search.places.length >= SEARCH_LIMIT && <p className={styles.resultsNote}>{SEARCH.capped}</p>}
      {found && <p className={styles.resultsCredit}>{credit}</p>}
    </section>
  );
}

const areaHref = (a: AreaRef) => `/areas/${a.kind}/${encodeURIComponent(a.key)}`;

/** True once something has been loading for a while. */
function useSlow(loading: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);
  return slow;
}
