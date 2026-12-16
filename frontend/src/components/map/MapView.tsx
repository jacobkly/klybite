"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as MapLibre, MapGeoJSONFeature, PointLike, StyleSpecification } from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isBusy } from "@/lib/api";
import { clientApi } from "@/lib/api-client";
import { BUSY_RETRY_MS, JURISDICTION } from "@/lib/config";
import { BUSY, CLEAR_FILTERS, FILTERS, MAP, NO_FILTER_RESULTS, SEARCH, activeFilters } from "@/lib/copy";
import {
  type Filters,
  MAP_DIMS,
  NO_FILTERS,
  activeCount,
  applyFilters,
  factsFromPin,
  factsFromSummary,
  filterEntries,
  writeFilters,
} from "@/lib/filters";
import { type MapData, buildMapData } from "@/lib/map-data";
import { BASEMAP_URL, type Style, quietStyle } from "@/lib/map-style";
import { type Pin, decodePins } from "@/lib/pins";
import { placeLinkId } from "@/lib/place-link";
import { MAX_QUERY, cleanQuery } from "@/lib/search";
import type { PlaceSummary } from "@/lib/types";
import { DESKTOP, PHONE, WIDE, useMedia } from "@/lib/use-media";
import { detentTop, pinOffset } from "@/lib/sheet";
import {
  DEFAULT_COLORS,
  DEFAULT_VIEW,
  INTERACTIVE,
  LAYER,
  NO_SELECTION,
  PLACE_ZOOM,
  SOURCE,
  inView,
  pinLayers,
  selectedFeature,
  sources,
} from "./layers";
import { FilterSheet } from "../filters/FilterSheet";
import { FilterIcon, SearchIcon } from "../icons";
import { FilterChips } from "./FilterChips";
import { HoverCard, PinPreview, StackPanel } from "./MapPanels";
import { addPinImages, bodyFont, readPinColors } from "./pin-images";
import { PlaceSheet } from "./PlaceSheet";
import { RESULTS_LIST, ResultsPanel } from "./ResultsPanel";
import { SplitPlace } from "./SplitPlace";
import { useMapSearch } from "./useMapSearch";
import styles from "./map.module.css";

type Status = "loading" | "ready" | "error" | "busy";
type Hover = { pin: Pin; x: number; y: number };

/** Taps get a little slack around each pin, so small dots are easy to hit. */
const TAP_SLACK = 6;
const CREDIT = `<a href="/about">${MAP.credit.replace("&", "&amp;")}</a>`;
/** The credit on a phone, in px. It wraps to two lines. */
const CREDIT_HEIGHT = 40;
const WORKER_URL = "/vendor/maplibre-gl-worker.mjs";
/** How close a new search can zoom in to fit its results. */
const RESULTS_MAX_ZOOM = 15;

type Props = {
  initialId: string | null;
  initialFilters?: Filters;
  /** The home page's Filters button lands here with the sheet open. */
  openFilters?: boolean;
  officialLabels?: Record<string, string>;
  /** A search to run on a desktop, from `q`. */
  initialQuery?: string;
  /** When the source data last changed, for the credit under search results. */
  updated?: string | null;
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
  updated = null,
  mapOnly = false,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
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
  const splitId = wide && split ? selectedId : null;
  const splitOpen = splitId !== null;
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

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let map: MapLibre | undefined;
    let cancelled = false;

    async function start(container: HTMLDivElement) {
      const font = bodyFont();
      const [maplibre, style, pins] = await Promise.all([
        import("maplibre-gl"),
        fetch(BASEMAP_URL).then((r) => {
          if (!r.ok) throw new Error(`Basemap style failed with ${r.status}`);
          return r.json() as Promise<Style>;
        }),
        clientApi.pins(JURISDICTION),
        // The letters on the badges are drawn with Inter, so wait for it.
        document.fonts?.load(`700 16px ${font}`).catch(() => undefined),
      ]);
      if (cancelled) return;

      // scripts/copy-map-worker.mjs puts this file in public/ before dev and build.
      maplibre.setWorkerUrl(WORKER_URL);
      const all = decodePins(pins);
      // A shared link opens on its place even when the filters would hide it.
      const initial = initialRef.current ? all.find((p) => p.id === initialRef.current) : undefined;
      setPins(all);

      const m = new maplibre.Map({
        container,
        style: quietStyle(style) as unknown as StyleSpecification,
        center: initial ? [initial.lng, initial.lat] : DEFAULT_VIEW.center,
        zoom: initial ? PLACE_ZOOM : DEFAULT_VIEW.zoom,
        minZoom: 8,
        maxZoom: 19,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      map = m;
      mapRef.current = m;
      m.touchZoomRotate.disableRotation();
      m.keyboard.disableRotation();
      // Never compact: "© OpenStreetMap" stays visible on every screen size.
      m.addControl(new maplibre.AttributionControl({ compact: false }), "bottom-right");
      m.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");

      // Pins go on as soon as the style is ready, not after every basemap tile has loaded.
      m.once("style.load", () => {
        const colors = readPinColors(DEFAULT_COLORS);
        addPinImages(m, colors, font);
        // Empty to start. The filter effect fills them as soon as the map is ready.
        for (const [id, source] of Object.entries(sources(buildMapData([]), CREDIT))) m.addSource(id, source);
        for (const layer of pinLayers(colors)) m.addLayer(layer);
        setStatus("ready");
      });

      wire(m);
    }

    // Reads the data through a ref, so taps always see what the filters left on the map.
    function wire(m: MapLibre) {
      const pick = (p: { x: number; y: number }): MapGeoJSONFeature | null => {
        const box: [PointLike, PointLike] = [
          [p.x - TAP_SLACK, p.y - TAP_SLACK],
          [p.x + TAP_SLACK, p.y + TAP_SLACK],
        ];
        return m.queryRenderedFeatures(box, { layers: INTERACTIVE })[0] ?? null;
      };

      m.on("click", (e) => {
        const hit = pick(e.point);
        const props = hit?.properties ?? {};
        const data = dataRef.current;
        if (!hit || !data) {
          setSelectedId(null);
          setStack(null);
        } else if (props.stack) {
          setSelectedId(null);
          setStack(data.stacks.get(String(props.stack)) ?? null);
        } else if (hit.layer.id === LAYER.clusters) {
          // Zoom in until the cluster splits apart.
          const center = (hit.geometry as Point).coordinates as [number, number];
          m.getSource<GeoJSONSource>(SOURCE.places)
            ?.getClusterExpansionZoom(Number(props.cluster_id))
            .then((zoom) => m.easeTo({ center, zoom: zoom + 0.25 }))
            .catch(() => m.easeTo({ center, zoom: m.getZoom() + 2 }));
        } else {
          const pin = data.byId.get(String(props.pid));
          if (pin) {
            setStack(null);
            setSelectedId(pin.id);
          }
        }
      });

      // The hover card is for mouse and trackpad. Touch gets the tap card only.
      const hoverable = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
      m.on("mousemove", (e) => {
        const hit = pick(e.point);
        m.getCanvas().style.cursor = hit ? "pointer" : "";
        if (!hoverable) return;
        const pin = hit?.properties?.pid ? dataRef.current?.byId.get(String(hit.properties.pid)) : undefined;
        if (!pin) return setHover(null);
        setHover((h) => {
          if (h?.pin.id === pin.id) return h;
          const at = m.project([pin.lng, pin.lat]);
          return { pin, x: at.x, y: at.y };
        });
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

  // The map draws whatever the filters let through.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m) return;
    const data = buildMapData(visible);
    dataRef.current = data;
    m.getSource<GeoJSONSource>(SOURCE.places)?.setData(data.places as FeatureCollection);
    m.getSource<GeoJSONSource>(SOURCE.closures)?.setData(data.closures as FeatureCollection);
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
    if (status !== "ready") return;
    const source = mapRef.current?.getSource<GeoJSONSource>(SOURCE.selected);
    source?.setData(selected ? selectedFeature(selected) : NO_SELECTION);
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

  // A place opened beside the map comes into view when it's hidden. Otherwise the map stays put.
  useEffect(() => {
    const m = mapRef.current;
    const pin = splitId ? byId.get(splitId) : undefined;
    if (status !== "ready" || !m || !pin) return;
    const frame = m.getContainer();
    const left = panel.current ? panel.current.getBoundingClientRect().right - frame.getBoundingClientRect().left : 0;
    const size = { width: frame.clientWidth, height: frame.clientHeight };
    if (inView(m.project([pin.lng, pin.lat]), size, left)) return;
    m.easeTo({ center: [pin.lng, pin.lat], offset: [left / 2, 0], duration: 400 });
  }, [splitId, byId, status]);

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
    if (status !== "ready") return;
    const pin = lifted ? byId.get(lifted) : undefined;
    mapRef.current?.getSource<GeoJSONSource>(SOURCE.lifted)?.setData(pin ? selectedFeature(pin) : NO_SELECTION);
  }, [lifted, byId, status]);

  // A new search brings its results into view, to the right of the panel. Once per search.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m || searching?.status !== "ready" || !searching.fit) return;
    if (fitted.current === searching) return;
    fitted.current = searching;
    const spots = searching.places.flatMap((r) => (r.location ? [r.location] : []));
    if (!spots.length) return;
    const lngs = spots.map((l) => l.lng);
    const lats = spots.map((l) => l.lat);
    const frame = m.getContainer().getBoundingClientRect();
    const right = panel.current ? panel.current.getBoundingClientRect().right - frame.left : 0;
    m.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: { top: 80, bottom: 48, left: right + 48, right: 64 }, maxZoom: RESULTS_MAX_ZOOM, duration: 600 },
    );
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

  return (
    <div
      className={styles.frame}
      data-sheet={(phone && selected !== null) || undefined}
      data-results={searching ? true : undefined}
      data-split={splitOpen || undefined}
      // On a wide screen, a link to a place opens it beside the map instead of leaving it.
      // This runs before the link's own click, so the link sees it handled.
      onClickCapture={(e) => {
        const id = wide ? placeLinkId(e) : null;
        if (!id) return;
        e.preventDefault();
        setSelectedId(id);
        setStack(null);
        setSplit(true);
      }}
    >
      <div ref={box} className={styles.map} role="region" aria-label={MAP.title} />

      <div className={styles.bar}>
        {/* A plain GET form to the search screen. Shared filters go along. Closures are map only.
            A desktop keeps search on the map instead. */}
        <form
          role="search"
          action="/search"
          method="get"
          className={`${styles.glass} ${styles.search}`}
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
          className={`${styles.glass} ${styles.filterButton}`}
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
        <FilterChips
          value={filters}
          disabled={!pins}
          onChange={(next) => {
            setFilters(next);
            // A stack may hold places the new filters hide
            setStack(null);
          }}
          onMore={() => setSheet(true)}
        />
      </div>

      {searching && (
        <ResultsPanel
          ref={panel}
          search={searching}
          places={shownResults}
          active={hover?.pin.id ?? selectedId}
          updated={updated}
          onHover={setLifted}
          onClose={closeSearch}
          onClearFilters={() => setFilters(NO_FILTERS)}
          onLeaveTop={() => input.current?.focus()}
        />
      )}

      {searching && moved && searching.status !== "loading" && (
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

      {status === "loading" && (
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

      {hover && hover.pin.id !== selected?.id && <HoverCard pin={hover.pin} x={hover.x} y={hover.y} />}
      {selected &&
        !splitOpen &&
        (phone ? (
          <PlaceSheet key={selected.id} pin={selected} onClose={closeSelected} />
        ) : (
          <PinPreview key={selected.id} pin={selected} onClose={closeSelected} />
        ))}
      {splitId && <SplitPlace id={splitId} onMap={showMapOnly} />}
      {stack && <StackPanel key={stack[0]?.id} pins={stack} onClose={() => setStack(null)} />}

      {sheet && pins && (
        <FilterSheet
          value={filters}
          items={facts}
          dims={MAP_DIMS}
          officialLabels={officialLabels}
          onApply={(next) => {
            setFilters(next);
            // A stack may hold places the new filters hide
            setStack(null);
            setSheet(false);
          }}
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}
