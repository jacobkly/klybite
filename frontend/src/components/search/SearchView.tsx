"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { clientApi } from "@/lib/api-client";
import {
  AREA_KINDS,
  CLEAR_FILTERS,
  FILTERS,
  NO_FILTER_RESULTS,
  SEARCH,
  activeFilters,
  areaTitle,
  countFor,
  errorLine,
  placesIn,
  searchAreaOnly,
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
import { FilterSheet } from "../filters/FilterSheet";
import { CloseIcon, FilterIcon, LocateIcon, MapIcon, SearchIcon } from "../icons";
import { FeedMap } from "../lists/ListMaps";
import { useOnline } from "../OfflineBanner";
import { PlaceRow } from "../place/PlaceRow";
import { SearchStart } from "./SearchStart";
import styles from "./SearchView.module.css";
import { rememberSearch } from "./recent-searches";

const LIMIT = SEARCH_LIMIT;
const DEBOUNCE = 250;
/** One letter matches half the county, so typeahead waits for two. Enter searches for one. */
const MIN_TYPEAHEAD = 2;
/** The area search takes up to 60 characters. */
const MAX_AREA_QUERY = 60;
/** Matches the 48rem breakpoint. Phones assume you're nearby. */
const PHONE = "(max-width: 47.99rem)";
/** A search this old gets a line saying it's still going. */
const SLOW = 4000;
/** A new set of places starts the map over, so it waits until the typing settles. */
const MAP_SETTLE = 600;
/** Rows in the loading shape. */
const SHAPES = [0, 1, 2, 3, 4, 5];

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
  /** Where the data is from and how fresh it is. */
  credit: string;
};

/**
 * Search (S3). Typeahead on name and address, with filters over the results and a map of them
 * beside the list on desktops. Ranking by distance happens on the device, so a location never
 * goes to the API.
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
  const [slow, setSlow] = useState(false);
  const online = useOnline();
  /** What to say when the last search failed, or null. */
  const [failed, setFailed] = useState<string | null>(props.initialFailed ? SEARCH.failed : null);
  const [filters, setFilters] = useState(props.initialFilters);
  const [sheet, setSheet] = useState(props.openFilters && Boolean(props.initialResults?.length));
  const [here, setHere] = useState<Here | null>(null);
  const [locating, setLocating] = useState<Locating>("off");

  const run = useCallback(async (q: string) => {
    const id = ++latest.current;
    shown.current = q;
    setSlow(false);
    if (!q) {
      setResult(null);
      setLoading(false);
      setFailed(null);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => id === latest.current && setSlow(true), SLOW);
    try {
      const [found, near] = await Promise.all([
        clientApi.search({ q, limit: LIMIT }),
        q.length <= MAX_AREA_QUERY
          ? clientApi.areas({ q, limit: 3 }).catch(() => null)
          : null,
      ]);
      if (id !== latest.current) return;
      setResult({ q, places: found.data, areas: near?.data ?? [] });
      setFailed(null);
    } catch (err) {
      if (id !== latest.current) return;
      setFailed(errorLine(err, SEARCH.failed));
    } finally {
      window.clearTimeout(timer);
      if (id === latest.current) {
        setLoading(false);
        setSlow(false);
      }
    }
  }, []);

  // Typeahead. Waits for a pause in typing, and skips what's already showing.
  useEffect(() => {
    const q = cleanQuery(query);
    if (q === shown.current || (q && q.length < MIN_TYPEAHEAD)) return;
    const timer = window.setTimeout(() => void run(q), q ? DEBOUNCE : 0);
    return () => window.clearTimeout(timer);
  }, [query, run]);

  // A search that failed offline runs again by itself once there's a connection
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && failed) void run(cleanQuery(query));
    wasOnline.current = online;
  }, [online, failed, query, run]);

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
  // The map doesn't care about order, so sorting by distance leaves it alone
  const mapped = useSettled(
    useMemo(() => (result ? applyFilters(result.places, factsFromSummary, filters) : []), [result, filters]),
    MAP_SETTLE,
  );
  const split = Boolean(result?.places.some((p) => p.location));

  const pick = (picked: string) => {
    setQuery(picked);
    rememberSearch(picked);
    void run(picked);
  };
  const remember = () => result && rememberSearch(result.q);

  return (
    <article className={styles.page} data-map="search" data-split={split || undefined}>
      <div className={styles.column}>
        <h1 className={styles.title}>{SEARCH.heading}</h1>

        <div className={styles.bar}>
          {/* A plain GET form, so search works before JavaScript loads */}
          <form
            role="search"
            action="/search"
            method="get"
            className={styles.search}
            onSubmit={(e) => {
              e.preventDefault();
              const q = cleanQuery(query);
              rememberSearch(q);
              void run(q);
              input.current?.blur();
            }}
          >
            <label htmlFor={inputId} className="visually-hidden">
              {SEARCH.label}
            </label>
            <SearchIcon size={22} className={styles.searchIcon} />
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
                <CloseIcon size={18} />
              </button>
            )}
            <button type="submit" className={styles.submit}>
              {SEARCH.submit}
            </button>
          </form>
        </div>

        <div className={styles.content} aria-busy={loading}>
          {slow && (
            <p role="status" className={styles.quiet}>
              {SEARCH.slow}
            </p>
          )}

          {failed && (
            <div role="alert" className={styles.notice}>
              <p>{online ? failed : SEARCH.offline}</p>
              <button type="button" className={styles.button} disabled={loading} onClick={() => void run(cleanQuery(query))}>
                {SEARCH.retry}
              </button>
            </div>
          )}

          {!result && !failed && !loading && <SearchStart onPick={pick} />}

          {!result && loading && (
            <div aria-hidden="true" className={styles.shapes}>
              {SHAPES.map((i) => (
                <span key={i} />
              ))}
            </div>
          )}

          {result && (
            <>
              {hasPlaces && result.areas.length > 0 && (
                <section>
                  <h2 id={areasId} className="visually-hidden">
                    {SEARCH.areas}
                  </h2>
                  <ul aria-labelledby={areasId} className={styles.areas}>
                    {result.areas.map((a) => (
                      <li key={areaHref(a)}>
                        <Link href={areaHref(a)} className={styles.area} onClick={remember}>
                          <MapIcon size={18} />
                          <span className={styles.areaName}>{a.name}</span>
                          <span className={styles.areaKind}>{a.district ?? AREA_KINDS[a.kind]}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section>
                <h2 id={placesId} className="visually-hidden">
                  {SEARCH.places}
                </h2>
                {hasPlaces && (
                  <div className={styles.tools}>
                    <div className={styles.found}>
                      <p role="status" className={styles.count}>
                        {countFor(visible.length, result.q, result.places.length >= LIMIT)}
                      </p>
                      <Sort locating={locating} onLocate={locate} />
                    </div>
                    <button
                      type="button"
                      className={styles.button}
                      aria-label={active ? activeFilters(active) : FILTERS.open}
                      onClick={() => setSheet(true)}
                    >
                      <FilterIcon size={18} />
                      {FILTERS.open}
                      {active > 0 && <span className={`${styles.badge} num`}>{active}</span>}
                    </button>
                  </div>
                )}

                {visible.length > 0 ? (
                  <ol aria-labelledby={placesId} className={styles.list} onClick={remember}>
                    {visible.map((p) => (
                      <li key={p.id}>
                        <PlaceRow place={p} withCity />
                      </li>
                    ))}
                  </ol>
                ) : hasPlaces ? (
                  <div className={styles.empty}>
                    <p>{NO_FILTER_RESULTS}</p>
                    <button type="button" className={styles.primary} onClick={() => setFilters(NO_FILTERS)}>
                      {CLEAR_FILTERS}
                    </button>
                  </div>
                ) : (
                  <div className={styles.empty}>
                    <p>{result.areas.length > 0 ? searchAreaOnly(result.q) : searchEmpty(result.q)}</p>
                    <div className={styles.emptyLinks}>
                      {result.areas.map((a, i) => (
                        <Link
                          key={areaHref(a)}
                          href={areaHref(a)}
                          className={i === 0 ? styles.primary : styles.button}
                          onClick={remember}
                        >
                          {placesIn(areaTitle(a.kind, a.name))}
                        </Link>
                      ))}
                      {result.areas.length === 0 && (
                        <Link href="/map" className={styles.primary}>
                          {SEARCH.openMap}
                        </Link>
                      )}
                    </div>
                  </div>
                )}

                {result.places.length >= LIMIT && <p className={styles.quiet}>{SEARCH.capped}</p>}
              </section>

              {hasPlaces && <p className={styles.credit}>{props.credit}</p>}
            </>
          )}
        </div>
      </div>

      {split && <FeedMap label={SEARCH.mapLabel} places={mapped} />}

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
    </article>
  );
}

const areaHref = (a: AreaRef) => `/areas/${a.kind}/${encodeURIComponent(a.key)}`;

/** The latest value, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

function Sort({ locating, onLocate }: { locating: Locating; onLocate: () => void }) {
  if (locating === "on") {
    return (
      <p className={styles.sort}>
        <span className={styles.sortName}>
          <LocateIcon size={16} />
          {SEARCH.closest}
        </span>
        <span className={styles.quiet}>{SEARCH.locationPrivate}</span>
      </p>
    );
  }
  return (
    <div className={styles.sort}>
      <span className={styles.sortName}>{SEARCH.bestMatch}</span>
      <button type="button" className={styles.textButton} onClick={onLocate} disabled={locating === "finding"}>
        <LocateIcon size={16} />
        {locating === "finding" ? SEARCH.locating : SEARCH.useLocation}
      </button>
      {locating === "failed" && <span className={styles.quiet}>{SEARCH.locationFailed}</span>}
    </div>
  );
}
