"use client";

import { type KeyboardEvent, type ReactNode, useId } from "react";
import {
  CLEAR_FILTERS,
  NO_FILTER_RESULTS,
  SEARCH,
  resultCount,
  resultsFor,
  searchEmpty,
} from "@/lib/copy";
import { SEARCH_LIMIT } from "@/lib/search";
import type { PlaceSummary } from "@/lib/types";
import { CloseIcon } from "../icons";
import { PlaceRow } from "../place/PlaceRow";
import type { MapSearch } from "./useMapSearch";
import styles from "./map.module.css";

/** The list's id, so search can send the arrow keys down into it. */
export const RESULTS_LIST = "map-results";

type Props = {
  search: MapSearch;
  /** What the map's filters let through. */
  places: PlaceSummary[];
  /** The place whose pin is under the mouse. */
  active: string | null;
  /** Where the data is from and how fresh it is. */
  credit: string;
  onHover: (id: string | null) => void;
  onClose: () => void;
  onClearFilters: () => void;
  /** Up from the first row goes back to search. */
  onLeaveTop: () => void;
  /** The letter switches, between the count and the list. */
  children?: ReactNode;
};

/**
 * Search results on the desktop map (S3), in a panel on the left. Hover or focus a row and its
 * pin lifts. Hover a pin and its row lights up.
 */
export function ResultsPanel({
  search,
  places,
  active,
  credit,
  onHover,
  onClose,
  onClearFilters,
  onLeaveTop,
  children,
}: Props) {
  const titleId = useId();
  const loading = search.status === "loading";
  const found = search.places.length > 0;

  function onKeyDown(e: KeyboardEvent<HTMLOListElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const links = [...e.currentTarget.querySelectorAll("a")];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (at < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && at === 0) return onLeaveTop();
    links[e.key === "ArrowDown" ? Math.min(at + 1, links.length - 1) : at - 1]?.focus();
  }

  return (
    <section className={styles.results} aria-labelledby={titleId} aria-busy={loading}>
      <header className={styles.resultsHead}>
        <h2 id={titleId} className={styles.resultsTitle}>
          {resultsFor(search.q)}
        </h2>
        <p role="status" className={styles.resultsCount}>
          {loading ? SEARCH.searching : search.status === "ready" ? resultCount(places.length, search.places.length >= SEARCH_LIMIT) : null}
        </p>
        <button type="button" className={styles.close} aria-label={SEARCH.close} onClick={onClose}>
          <CloseIcon size={18} />
        </button>
      </header>

      {found && <div className={styles.resultsKeys}>{children}</div>}

      <div className={styles.resultsBody}>
        {search.error && (
          <p role="alert" className={styles.resultsNote}>
            {search.error}
          </p>
        )}

        {places.length > 0 && (
          <ol id={RESULTS_LIST} className={styles.resultsList} aria-labelledby={titleId} onKeyDown={onKeyDown}>
            {places.map((p) => (
              <li
                key={p.id}
                data-active={p.id === active || undefined}
                onMouseEnter={() => onHover(p.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(p.id)}
                onBlur={() => onHover(null)}
              >
                <PlaceRow place={p} withCity />
              </li>
            ))}
          </ol>
        )}

        {search.status === "ready" && !found && <p className={styles.resultsNote}>{searchEmpty(search.q)}</p>}

        {found && places.length === 0 && !loading && (
          <div className={styles.resultsNote}>
            <p>{NO_FILTER_RESULTS}</p>
            <button type="button" className={styles.more} onClick={onClearFilters}>
              {CLEAR_FILTERS}
            </button>
          </div>
        )}

        {search.places.length >= SEARCH_LIMIT && <p className={styles.resultsNote}>{SEARCH.capped}</p>}
        {found && <p className={styles.resultsCredit}>{credit}</p>}
      </div>
    </section>
  );
}
