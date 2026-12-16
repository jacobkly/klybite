"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { JURISDICTION } from "@/lib/config";
import {
  AREA_KINDS,
  CLEAR_FILTERS,
  FILTERS,
  NO_FILTER_RESULTS,
  SEARCH,
  activeFilters,
  attributionLine,
  errorLine,
  resultCount,
  searchEmpty,
} from "@/lib/copy";
import {
  type Filters,
  NO_FILTERS,
  SEARCH_DIMS,
  activeCount,
  applyFilters,
  factsFromSummary,
  filterEntries,
  writeFilters,
} from "@/lib/filters";
import { type Here, MAX_QUERY, SEARCH_LIMIT, cleanQuery, rankResults } from "@/lib/search";
import type { AreaRef, PlaceSummary } from "@/lib/types";
import { ExploreMenu } from "../ExploreMenu";
import { FilterSheet } from "../filters/FilterSheet";
import { CloseIcon, FilterIcon, LocateIcon, MapIcon, SearchIcon } from "../icons";
import { PlaceRow } from "../place/PlaceRow";
import styles from "./SearchView.module.css";

const LIMIT = SEARCH_LIMIT;
const DEBOUNCE = 250;
/** One letter matches half the county, so typeahead waits for two. Enter searches for one. */
const MIN_TYPEAHEAD = 2;
/** The area search takes up to 60 characters. */
const MAX_AREA_QUERY = 60;
/** Matches the 48rem breakpoint. Phones assume you're nearby. */
const PHONE = "(max-width: 47.99rem)";

type Result = { q: string; places: PlaceSummary[]; areas: AreaRef[] };
type Locating = "off" | "finding" | "on" | "failed";

type Props = {
  initialQuery: string;
  /** null before the first search, or when it failed. */
  initialResults: PlaceSummary[] | null;
  initialAreas: AreaRef[];
  initialFailed: boolean;
  initialFilters: Filters;
  openFilters: boolean;
  officialLabels: Record<string, string>;
  updated: string | null;
};

/**
 * Search (S3). Typeahead on name and address, with filters over the results.
 * Ranking by distance happens on the device, so a location never goes to the API.
 */
export function SearchView(props: Props) {
  const inputId = useId();
  const placesId = useId();
  const areasId = useId();
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [query, setQuery] = useState(props.initialQuery);
  const [result, setResult] = useState<Result | null>(
    props.initialQuery && props.initialResults
      ? { q: props.initialQuery, places: props.initialResults, areas: props.initialAreas }
      : null,
  );
  const shown = useRef(result?.q ?? "");
  const [loading, setLoading] = useState(false);
  /** What to say when the last search failed, or null. */
  const [failed, setFailed] = useState<string | null>(props.initialFailed ? SEARCH.failed : null);
  const [filters, setFilters] = useState(props.initialFilters);
  const [sheet, setSheet] = useState(props.openFilters && Boolean(props.initialResults?.length));
  const [here, setHere] = useState<Here | null>(null);
  const [locating, setLocating] = useState<Locating>("off");

  const run = useCallback(async (q: string) => {
    const id = ++latest.current;
    shown.current = q;
    if (!q) {
      setResult(null);
      setLoading(false);
      setFailed(null);
      return;
    }
    setLoading(true);
    try {
      const [found, near] = await Promise.all([
        clientApi.search({ q, limit: LIMIT }),
        q.length <= MAX_AREA_QUERY
          ? clientApi.areas({ q, jurisdiction: JURISDICTION, limit: 3 }).catch(() => null)
          : null,
      ]);
      if (id !== latest.current) return;
      setResult({ q, places: found.data, areas: near?.data ?? [] });
      setFailed(null);
    } catch (err) {
      if (id !== latest.current) return;
      setFailed(errorLine(err, SEARCH.failed));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, []);

  // Typeahead. Waits for a pause in typing, and skips what's already showing.
  useEffect(() => {
    const q = cleanQuery(query);
    if (q === shown.current || (q && q.length < MIN_TYPEAHEAD)) return;
    const timer = window.setTimeout(() => void run(q), q ? DEBOUNCE : 0);
    return () => window.clearTimeout(timer);
  }, [query, run]);

  // The URL says what's on screen, so it can be shared or reloaded.
  const q = result?.q ?? "";
  useEffect(() => {
    const url = new URL(window.location.href);
    const params = writeFilters(url.searchParams, filters);
    if (q) params.set("q", q);
    else params.delete("q");
    params.delete("filters");
    url.search = params.toString();
    window.history.replaceState(window.history.state, "", url);
  }, [q, filters]);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setLocating("failed");
    setLocating("finding");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setLocating("on");
      },
      () => setLocating("failed"),
      { maximumAge: 300_000, timeout: 10_000 },
    );
  }, []);

  // On a phone, use the location if the browser already allows it. Never ask without a tap.
  useEffect(() => {
    if (!window.matchMedia?.(PHONE).matches || !navigator.permissions) return;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((s) => {
        if (s.state === "granted") locate();
      })
      .catch(() => undefined);
  }, [locate]);

  const ranked = useMemo(() => (result ? rankResults(result.places, here) : []), [result, here]);
  const facts = useMemo(() => (result ? result.places.map(factsFromSummary) : []), [result]);
  const visible = useMemo(() => applyFilters(ranked, factsFromSummary, filters), [ranked, filters]);
  const active = activeCount(filters);
  const hasPlaces = Boolean(result?.places.length);

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        {/* A plain GET form, so search works before JavaScript loads */}
        <form
          role="search"
          action="/search"
          method="get"
          className={styles.search}
          onSubmit={(e) => {
            e.preventDefault();
            void run(cleanQuery(query));
            input.current?.blur();
          }}
        >
          <label htmlFor={inputId} className="visually-hidden">
            {SEARCH.label}
          </label>
          <SearchIcon size={20} className={styles.searchIcon} />
          <input
            ref={input}
            id={inputId}
            className={styles.input}
            type="search"
            name="q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={SEARCH.placeholder}
            maxLength={MAX_QUERY}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            // Search is the whole screen, so the keyboard should be ready
            autoFocus={!props.initialQuery}
          />
          {filterEntries(filters).map(([k, v]) => (
            <input key={`${k}=${v}`} type="hidden" name={k} value={v} />
          ))}
          {query && (
            <button
              type="button"
              className={styles.clearQuery}
              aria-label={SEARCH.clear}
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
            >
              <CloseIcon size={16} />
            </button>
          )}
        </form>
        <button
          type="button"
          className={styles.filterButton}
          aria-label={active ? activeFilters(active) : FILTERS.open}
          disabled={!hasPlaces}
          onClick={() => setSheet(true)}
        >
          <FilterIcon size={20} />
          {active > 0 && (
            <span className={`${styles.badge} num`} aria-hidden="true">
              {active}
            </span>
          )}
        </button>
      </div>

      <div className={styles.content} aria-busy={loading}>
        {failed && (
          <p role="alert" className={styles.notice}>
            {failed}
          </p>
        )}

        {!result && !failed && (
          <div className={styles.start}>
            <p className={styles.intro}>{SEARCH.intro}</p>
            <ExploreMenu />
          </div>
        )}

        {result && (
          <>
            {result.areas.length > 0 && (
              <section className={styles.section}>
                <h2 id={areasId} className={styles.heading}>
                  {SEARCH.areas}
                </h2>
                <ul aria-labelledby={areasId} className={styles.areas}>
                  {result.areas.map((a) => (
                    <li key={`${a.kind}/${a.key}`}>
                      <Link href={`/areas/${a.kind}/${encodeURIComponent(a.key)}`} className={styles.area}>
                        <MapIcon size={16} />
                        <span className={styles.areaName}>{a.name}</span>
                        <span className={styles.areaKind}>{a.district ?? AREA_KINDS[a.kind]}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className={styles.section}>
              <h2 id={placesId} className="visually-hidden">
                {SEARCH.places}
              </h2>
              {hasPlaces && (
                <div className={styles.tools}>
                  <p role="status" className={styles.count}>
                    {resultCount(visible.length)}
                  </p>
                  <Sort locating={locating} onLocate={locate} />
                </div>
              )}

              {visible.length > 0 ? (
                <ol aria-labelledby={placesId} className={styles.list}>
                  {visible.map((p) => (
                    <li key={p.id}>
                      <PlaceRow place={p} withCity />
                    </li>
                  ))}
                </ol>
              ) : hasPlaces ? (
                <div className={styles.empty}>
                  <p>{NO_FILTER_RESULTS}</p>
                  <button type="button" className={styles.emptyAction} onClick={() => setFilters(NO_FILTERS)}>
                    {CLEAR_FILTERS}
                  </button>
                </div>
              ) : (
                <p className={styles.empty}>{searchEmpty(result.q)}</p>
              )}

              {result.places.length >= LIMIT && <p className={styles.note}>{SEARCH.capped}</p>}
            </section>

            {hasPlaces && <p className={styles.attribution}>{attributionLine(props.updated)}</p>}
          </>
        )}
      </div>

      {sheet && (
        <FilterSheet
          value={filters}
          items={facts}
          dims={SEARCH_DIMS}
          officialLabels={props.officialLabels}
          onApply={(next) => {
            setFilters(next);
            setSheet(false);
          }}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}

function Sort({ locating, onLocate }: { locating: Locating; onLocate: () => void }) {
  if (locating === "on") {
    return (
      <p className={styles.sort}>
        <span className={styles.sortName}>
          <LocateIcon size={14} />
          {SEARCH.closest}
        </span>
        <span className={styles.private}>{SEARCH.locationPrivate}</span>
      </p>
    );
  }
  return (
    <div className={styles.sort}>
      <span className={styles.sortName}>{SEARCH.bestMatch}</span>
      <button type="button" className={styles.locate} onClick={onLocate} disabled={locating === "finding"}>
        <LocateIcon size={14} />
        {locating === "finding" ? SEARCH.locating : SEARCH.useLocation}
      </button>
      {locating === "failed" && <span className={styles.private}>{SEARCH.locationFailed}</span>}
    </div>
  );
}
