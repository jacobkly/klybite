"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibre } from "maplibre-gl";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isBusy } from "@/lib/api";
import { clientApi } from "@/lib/api-client";
import { BUSY_RETRY_MS } from "@/lib/config";
import { BUSY, CLEAR_FILTERS, FILTERS, MAP, NO_FILTER_RESULTS, SEARCH, SPLIT, activeFilters, attributionLine } from "@/lib/copy";
import {
  type Filters,
  MAP_DIMS,
  NO_FILTERS,
  activeCount,
  applyFilters,
  countOptions,
  factsFromPin,
  factsFromSummary,
  filterEntries,
  writeFilters,
} from "@/lib/filters";
import { type Bounds, boundsOf } from "@/lib/geo";
import { type MapData, type Mix, buildMapData } from "@/lib/map-data";
import { type Pin, decodePins } from "@/lib/pins";
import { placeLinkId } from "@/lib/place-link";
import { MAX_QUERY, cleanQuery } from "@/lib/search";
import type { PlaceSummary } from "@/lib/types";
import { DESKTOP, PHONE, WIDE, useMedia } from "@/lib/use-media";
import { detentTop, pinOffset } from "@/lib/sheet";
import { DEFAULT_VIEW, LAYER, PLACE_ZOOM, inView } from "./layers";
import {
  type Hover,
  addPinLayers,
  createMap,
  drawPins,
  featureAt,
  hoverAt,
  loadMapKit,
  openCluster,
  raisePin,
} from "./live-map";
import { FilterSheet } from "../filters/FilterSheet";
import { FilterIcon, SearchIcon } from "../icons";
import { LetterKeys } from "./LetterKeys";
import { MapKey } from "./MapKey";
import { HoverCard, PinPreview, StackPanel } from "./MapPanels";
import { MapSummary } from "./MapSummary";
import { PlaceSheet } from "./PlaceSheet";
import { RESULTS_LIST, ResultsPanel } from "./ResultsPanel";
import { SplitPlace } from "./SplitPlace";
import { useMapSearch } from "./useMapSearch";
import styles from "./map.module.css";

type Status = "loading" | "ready" | "error" | "busy";

/** The credit on a phone, in px. It wraps to two lines. */
const CREDIT_HEIGHT = 40;
/** How close a new search can zoom in to fit its results. */
const RESULTS_MAX_ZOOM = 15;
const NO_MIX: Mix = { A: 0, B: 0, C: 0, D: 0, NEW: 0 };

type Props = {
  initialId: string | null;
  initialFilters?: Filters;
  /** The home page's Filters button lands here with the sheet open. */
  openFilters?: boolean;
  officialLabels?: Record<string, string>;
  /** A search to run on a desktop, from `q`. */
  initialQuery?: string;
  /** Where the data is from and how fresh it is, for under search results. */
  credit?: string;
  /** A wide screen shows the place's card instead of the split, from `view=map`. */
  mapOnly?: boolean;
};

/**
 * The live map (S1 and S2). The pin snapshot loads once, then everything happens on the device,
 * filters included. React state is the source of truth for what's shown, and the map follows it.
 */
export function MapView({
  initialId,
  initialFilters = NO_FILTERS,
  openFilters = false,
  officialLabels = {},
  initialQuery = "",
  credit = attributionLine(null, []),
  mapOnly = false,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const placePanel = useRef<HTMLElement>(null);
  /** What opened the place, so closing it goes back there. */
  const opener = useRef<HTMLElement | null>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const dataRef = useRef<MapData | null>(null);
  const initialRef = useRef(initialId);
  const queryRef = useRef(cleanQuery(initialQuery));
  const fitted = useRef<object | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [pins, setPins] = useState<Pin[] | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [sheet, setSheet] = useState(openFilters);
  /** The open place. Usually a pin, but a wide screen can open one the map can't show. */
  const [selectedId, setSelectedId] = useState(initialId);
  /** The part of the map in the open, for the numbers in the desktop panel. */
  const [bounds, setBounds] = useState<Bounds | null>(null);
  /** Wide screens open places beside the map, unless someone picked map only. */
  const [split, setSplit] = useState(!mapOnly);
  const [stack, setStack] = useState<Pin[] | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [query, setQuery] = useState(() => cleanQuery(initialQuery));
  /** The result whose pin is lifted, from a hovered or focused row. */
  const [lifted, setLifted] = useState<string | null>(null);
  /** The map moved by hand since the last search, so "Search this area" shows. */
  const [moved, setMoved] = useState(false);
  const phone = useMedia(PHONE);
  const desktop = useMedia(DESKTOP);
  const wide = useMedia(WIDE);
  const { search, run, clear } = useMapSearch();
  const closeSelected = useCallback(() => setSelectedId(null), []);

  // On a desktop, search shows its results in a panel and the map shows only their pins.
  const searching = desktop ? search : null;
  const results = searching && searching.places.length > 0 ? searching.places : null;
  const byId = useMemo(() => new Map((pins ?? []).map((p) => [p.id, p])), [pins]);
  const selected = (selectedId && byId.get(selectedId)) || null;
  // A desktop opens a place without leaving the map: beside it when wide, else over the left panel.
  const splitId = desktop && (split || !wide) ? selectedId : null;
  const splitOpen = wide && splitId !== null;
  const covered = splitId !== null && !wide;
  const resultFacts = useCallback(
    (r: PlaceSummary) => {
      const pin = byId.get(r.id);
      return pin ? factsFromPin(pin) : factsFromSummary(r);
    },
    [byId],
  );

  const facts = useMemo(
    () => (results ? results.map(resultFacts) : pins ? pins.map(factsFromPin) : []),
    [results, resultFacts, pins],
  );
  const visible = useMemo(() => {
    if (!pins) return [];
    const ids = results && new Set(results.map((r) => r.id));
    return applyFilters(ids ? pins.filter((p) => ids.has(p.id)) : pins, factsFromPin, filters);
  }, [pins, results, filters]);
  const shownResults = useMemo(
    () => (searching ? applyFilters(searching.places, resultFacts, filters) : []),
    [searching, resultFacts, filters],
  );
  const active = activeCount(filters);
  // The letters count what the panel is about: the results, or the places in view.
  const counts = useMemo(() => {
    if (!desktop || !pins || (!results && !bounds)) return null;
    return countOptions(results ? facts : within(pins, bounds!).map(factsFromPin), filters);
  }, [desktop, pins, results, bounds, facts, filters]);
  const mix: Mix | null = counts && {
    A: counts.tier.A ?? 0,
    B: counts.tier.B ?? 0,
    C: counts.tier.C ?? 0,
    D: counts.tier.D ?? 0,
    NEW: (counts.tier.NEW ?? 0) + (counts.tier.UNRATED ?? 0),
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let map: MapLibre | undefined;
    let cancelled = false;

    async function start(container: HTMLDivElement) {
      const [kit, pins] = await Promise.all([loadMapKit(), clientApi.pins()]);
      if (cancelled) return;

      const all = decodePins(pins);
      // A shared link opens on its place even when the filters would hide it.
      const initial = initialRef.current ? all.find((p) => p.id === initialRef.current) : undefined;
      setPins(all);

      const m = createMap(kit, container, {
        center: initial ? [initial.lng, initial.lat] : DEFAULT_VIEW.center,
        zoom: initial ? PLACE_ZOOM : DEFAULT_VIEW.zoom,
      });
      map = m;
      mapRef.current = m;

      // Pins go on as soon as the style is ready, not after every basemap tile has loaded.
      // Empty to start. The filter effect fills them as soon as the map is ready.
      m.once("style.load", () => {
        addPinLayers(m, kit.font);
        setStatus("ready");
      });

      wire(m);
    }

    // Reads the data through a ref, so taps always see what the filters left on the map.
    function wire(m: MapLibre) {
      m.on("click", (e) => {
        const hit = featureAt(m, e.point);
        const props = hit?.properties ?? {};
        const data = dataRef.current;
        if (!hit || !data) {
          setSelectedId(null);
          setStack(null);
        } else if (props.stack) {
          setSelectedId(null);
          setStack(data.stacks.get(String(props.stack)) ?? null);
        } else if (hit.layer.id === LAYER.rings) {
          openCluster(m, hit);
        } else {
          const pin = data.byId.get(String(props.pid));
          if (pin) {
            opener.current = m.getCanvas();
            setStack(null);
            setSelectedId(pin.id);
          }
        }
      });

      // The hover card is for mouse and trackpad. Touch gets the tap card only.
      const hoverable = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
      m.on("mousemove", (e) => {
        const hit = featureAt(m, e.point);
        m.getCanvas().style.cursor = hit ? "pointer" : "";
        if (!hoverable) return;
        const next = hoverAt(m, hit, dataRef.current?.byId);
        setHover((h) => (h && h.key === next?.key ? h : next));
      });
      m.on("mouseout", () => setHover(null));
      m.on("movestart", () => setHover(null));
      // Only a move by hand. The map fitting itself to results doesn't count.
      m.on("moveend", (e) => {
        if (e.originalEvent) setMoved(true);
      });
    }

    start(el).catch((err: unknown) => {
      if (!cancelled) setStatus(isBusy(err) ? "busy" : "error");
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      dataRef.current = null;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus("loading");
    setAttempt((a) => a + 1);
  }, []);

  // The API asked us to slow down, so wait a while and try again without being asked.
  useEffect(() => {
    if (status !== "busy") return;
    const timer = setTimeout(retry, BUSY_RETRY_MS);
    return () => clearTimeout(timer);
  }, [status, retry]);

  // The desktop panel talks about the part of the map to its right, so it needs to know where that is.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m || !desktop) return;
    const read = () => {
      const { clientWidth, clientHeight } = m.getContainer();
      const nw = m.unproject([rightEdge(m, side.current), 0]);
      const se = m.unproject([clientWidth, clientHeight]);
      setBounds([
        [nw.lng, se.lat],
        [se.lng, nw.lat],
      ]);
    };
    read();
    m.on("moveend", read);
    return () => void m.off("moveend", read);
  }, [status, desktop]);

  // The map draws whatever the filters let through.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m) return;
    const data = buildMapData(visible);
    dataRef.current = data;
    drawPins(m, data);
  }, [visible, status]);

  // The URL keeps the filters, so the map can be shared or reloaded as it is.
  useEffect(() => {
    const url = new URL(window.location.href);
    const params = writeFilters(url.searchParams, filters);
    params.delete("filters");
    url.search = params.toString();
    window.history.replaceState(window.history.state, "", url);
  }, [filters]);

  // The map draws whatever React says is selected.
  useEffect(() => {
    if (status === "ready" && mapRef.current) raisePin(mapRef.current, "selected", selected);
  }, [selected, status]);

  // The URL keeps the open place, and map only on a wide screen. A place with no pin and no
  // split has nothing on screen, so it's left out.
  const shownId = splitId ?? selected?.id ?? null;
  useEffect(() => {
    const url = new URL(window.location.href);
    if (shownId) url.searchParams.set("p", shownId);
    else url.searchParams.delete("p");
    if (shownId && wide && !split) url.searchParams.set("view", "map");
    else url.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", url);
  }, [shownId, wide, split]);

  // The map gets narrower when a place opens beside it. Keep what's on its left edge in place,
  // so the map doesn't jump under the search panel.
  useLayoutEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m) return;
    const before = m.getCanvas().clientWidth;
    m.resize();
    const after = m.getCanvas().clientWidth;
    if (after !== before) m.panBy([(after - before) / 2, 0], { duration: 0 });
  }, [splitOpen, status]);

  // A place over the left panel takes the focus, and gives it back when it closes.
  useEffect(() => {
    if (!covered) return;
    placePanel.current?.focus({ preventScroll: true });
    const search = input.current;
    return () => {
      if (document.activeElement !== document.body) return;
      const back = opener.current?.isConnected ? opener.current : search;
      back?.focus({ preventScroll: true });
    };
  }, [covered]);

  // A place opened next to the map comes into view when it's hidden. Otherwise the map stays put.
  useEffect(() => {
    const m = mapRef.current;
    const pin = splitId ? byId.get(splitId) : undefined;
    if (status !== "ready" || !m || !pin) return;
    const frame = m.getContainer();
    const left = rightEdge(m, placePanel.current && covered ? placePanel.current : side.current);
    const size = { width: frame.clientWidth, height: frame.clientHeight };
    if (inView(m.project([pin.lng, pin.lat]), size, left)) return;
    m.easeTo({ center: [pin.lng, pin.lat], offset: [left / 2, 0], duration: 400 });
  }, [splitId, covered, byId, status]);

  // On a phone the sheet covers the bottom 70%, so bring the pin into the map left above it.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !phone || !selected || !m) return;
    const frame = m.getContainer();
    const height = frame.clientHeight;
    // The credit sits under the search bar while the sheet is open, so it's the lowest thing on top.
    // It can still be empty on a shared link, so leave room for its two lines.
    const credit = frame.querySelector(".maplibregl-ctrl-bottom-right");
    const covered = credit ? credit.getBoundingClientRect().top - frame.getBoundingClientRect().top + CREDIT_HEIGHT : 0;
    m.easeTo({
      center: [selected.lng, selected.lat],
      offset: [0, pinOffset(height, detentTop("half", height), covered)],
      duration: 350,
    });
  }, [selected, status, phone]);

  // A desktop runs the search a shared link came with.
  useEffect(() => {
    if (!desktop || !queryRef.current) return;
    void run(queryRef.current);
    queryRef.current = "";
  }, [desktop, run]);

  // The URL keeps the search too, on a desktop.
  const q = searching?.q ?? "";
  useEffect(() => {
    if (!desktop) return;
    const url = new URL(window.location.href);
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [q, desktop]);

  // Hovering or focusing a result lifts its pin.
  useEffect(() => {
    if (status === "ready" && mapRef.current) raisePin(mapRef.current, "lifted", byId.get(lifted ?? ""));
  }, [lifted, byId, status]);

  // A new search brings its results into view, to the right of the panel. Once per search.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m || searching?.status !== "ready" || !searching.fit) return;
    if (fitted.current === searching) return;
    fitted.current = searching;
    const bounds = boundsOf(searching.places.flatMap((r) => (r.location ? [r.location] : [])));
    if (!bounds) return;
    m.fitBounds(bounds, {
      padding: { top: 80, bottom: 48, left: rightEdge(m, side.current) + 48, right: 64 },
      maxZoom: RESULTS_MAX_ZOOM,
      duration: 600,
    });
  }, [searching, status]);

  const submit = useCallback(
    (raw: string) => {
      setSelectedId(null);
      setStack(null);
      setLifted(null);
      setMoved(false);
      void run(cleanQuery(raw));
    },
    [run],
  );

  const closeSearch = useCallback(() => {
    clear();
    setQuery("");
    setLifted(null);
    setMoved(false);
    input.current?.focus();
  }, [clear]);

  const searchArea = useCallback(() => {
    const m = mapRef.current;
    if (!m || !searching) return;
    const { lat, lng } = m.getCenter();
    setMoved(false);
    void run(searching.q, { lat, lng });
  }, [run, searching]);

  // Map only keeps the pin and its card. A place with no pin has nothing left to show.
  const showMapOnly = useCallback(() => {
    setSplit(false);
    if (!selected) setSelectedId(null);
  }, [selected]);

  const changeFilters = useCallback((next: Filters) => {
    setFilters(next);
    // A stack may hold places the new filters hide
    setStack(null);
  }, []);

  // Escape closes the card, the list or the place beside the map.
  useEffect(() => {
    if (!selectedId && !stack) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setSelectedId(null);
      setStack(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedId, stack]);

  const letters = <LetterKeys value={filters} mix={mix ?? NO_MIX} disabled={!mix} onChange={changeFilters} />;

  return (
    <div
      className={styles.frame}
      data-sheet={(phone && selected !== null) || undefined}
      data-split={splitOpen || undefined}
      // On a desktop, a link to a place opens it next to the map instead of leaving it.
      // This runs before the link's own click, so the link sees it handled.
      onClickCapture={(e) => {
        const id = desktop ? placeLinkId(e) : null;
        if (!id) return;
        e.preventDefault();
        opener.current = (e.target as Element).closest("a");
        setSelectedId(id);
        setStack(null);
        setSplit(true);
      }}
    >
      <div ref={box} className={styles.map} role="region" aria-label={MAP.title} />

      <div ref={side} className={styles.side} inert={covered}>
        <div className={styles.bar}>
          {/* A plain GET form to the search screen. Shared filters go along. Closures are map only.
              A desktop keeps search on the map instead. */}
          <form
            role="search"
            action="/search"
            method="get"
            className={`${styles.chrome} ${styles.search}`}
            onSubmit={(e) => {
              if (!desktop) return;
              e.preventDefault();
              submit(query);
            }}
          >
            <label htmlFor="map-q" className="visually-hidden">
              {SEARCH.label}
            </label>
            <button type="submit" className={styles.searchSubmit} aria-label={SEARCH.title}>
              <SearchIcon size={20} />
            </button>
            <input
              ref={input}
              id="map-q"
              className={styles.searchInput}
              type="search"
              name="q"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Down from search goes into the results
                const first = searching && e.key === "ArrowDown" && document.querySelector<HTMLElement>(`#${RESULTS_LIST} a`);
                if (!first) return;
                e.preventDefault();
                first.focus();
              }}
              placeholder={SEARCH.placeholder}
              enterKeyHint="search"
              autoComplete="off"
              maxLength={MAX_QUERY}
            />
            {filterEntries({ ...filters, closed: false }).map(([k, v]) => (
              <input key={`${k}=${v}`} type="hidden" name={k} value={v} />
            ))}
          </form>
          <button
            type="button"
            className={`${styles.chrome} ${styles.filterButton}`}
            aria-label={active ? activeFilters(active) : FILTERS.open}
            disabled={!pins}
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

        {searching ? (
          <ResultsPanel
            search={searching}
            places={shownResults}
            active={hover?.pin?.id ?? selectedId}
            credit={credit}
            onHover={setLifted}
            onClose={closeSearch}
            onClearFilters={() => setFilters(NO_FILTERS)}
            onLeaveTop={() => input.current?.focus()}
          >
            {letters}
          </ResultsPanel>
        ) : (
          desktop &&
          status !== "error" &&
          status !== "busy" && (
            <MapSummary shown={counts?.total ?? 0} mix={mix}>
              {letters}
            </MapSummary>
          )
        )}
      </div>

      {searching && moved && !covered && searching.status !== "loading" && (
        <button type="button" className={styles.thisArea} onClick={searchArea}>
          <SearchIcon size={16} />
          {SEARCH.thisArea}
        </button>
      )}

      {!searching && status === "ready" && pins && visible.length === 0 && (
        <div role="status" className={styles.error}>
          <p>{NO_FILTER_RESULTS}</p>
          <button type="button" className={styles.retry} onClick={() => setFilters(NO_FILTERS)}>
            {CLEAR_FILTERS}
          </button>
        </div>
      )}

      {status === "loading" && (!desktop || searching) && (
        <p role="status" className={styles.status}>
          {MAP.loading}
        </p>
      )}

      {(status === "error" || status === "busy") && (
        <div role="alert" className={styles.error}>
          <p>{status === "busy" ? BUSY : MAP.failed}</p>
          <button type="button" className={styles.retry} onClick={retry}>
            {MAP.retry}
          </button>
        </div>
      )}

      {!desktop && !selected && !stack && <MapKey />}

      {hover && hover.key !== selected?.id && <HoverCard hover={hover} />}
      {selected &&
        !splitId &&
        (phone ? (
          <PlaceSheet key={selected.id} pin={selected} onClose={closeSelected} />
        ) : (
          <PinPreview key={selected.id} pin={selected} onClose={closeSelected} />
        ))}
      {splitId && (
        <SplitPlace
          ref={placePanel}
          id={splitId}
          back={covered ? (searching ? SPLIT.toResults : SPLIT.toMap) : undefined}
          onMap={covered ? closeSelected : showMapOnly}
        />
      )}
      {stack && <StackPanel key={stack[0]?.id} pins={stack} onClose={() => setStack(null)} />}

      {sheet && pins && (
        <FilterSheet
          value={filters}
          items={facts}
          dims={MAP_DIMS}
          officialLabels={officialLabels}
          onApply={(next) => {
            changeFilters(next);
            setSheet(false);
          }}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}

/** Where a panel on the left ends, in the map's own px. */
function rightEdge(m: MapLibre, panel: HTMLElement | null): number {
  return panel ? panel.getBoundingClientRect().right - m.getContainer().getBoundingClientRect().left : 0;
}

function within(pins: Pin[], [[west, south], [east, north]]: Bounds): Pin[] {
  return pins.filter((p) => p.lng >= west && p.lng <= east && p.lat >= south && p.lat <= north);
}
