"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as MapLibre, MapGeoJSONFeature, PointLike, StyleSpecification } from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
  filterEntries,
  writeFilters,
} from "@/lib/filters";
import { type MapData, buildMapData } from "@/lib/map-data";
import { BASEMAP_URL, type Style, quietStyle } from "@/lib/map-style";
import { type Pin, decodePins } from "@/lib/pins";
import { detentTop, pinOffset } from "@/lib/sheet";
import {
  DEFAULT_COLORS,
  DEFAULT_VIEW,
  INTERACTIVE,
  LAYER,
  NO_SELECTION,
  PLACE_ZOOM,
  SOURCE,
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
import styles from "./map.module.css";

type Status = "loading" | "ready" | "error" | "busy";
type Hover = { pin: Pin; x: number; y: number };

/** Taps get a little slack around each pin, so small dots are easy to hit. */
const TAP_SLACK = 6;
const CREDIT = `<a href="/about">${MAP.credit.replace("&", "&amp;")}</a>`;
const WORKER_URL = "/vendor/maplibre-gl-worker.mjs";
/** Matches the 48rem breakpoint in the CSS. Phones get the sheet, bigger screens the card. */
const PHONE = "(max-width: 47.99rem)";

type Props = {
  initialId: string | null;
  initialFilters?: Filters;
  /** The home page's Filters button lands here with the sheet open. */
  openFilters?: boolean;
  officialLabels?: Record<string, string>;
};

/**
 * The live map (S1 and S2). The pin snapshot loads once, then everything happens on the device,
 * filters included. React state is the source of truth for what's shown, and the map follows it.
 */
export function MapView({ initialId, initialFilters = NO_FILTERS, openFilters = false, officialLabels = {} }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const dataRef = useRef<MapData | null>(null);
  const initialRef = useRef(initialId);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [pins, setPins] = useState<Pin[] | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [sheet, setSheet] = useState(openFilters);
  const [selected, setSelected] = useState<Pin | null>(null);
  const [stack, setStack] = useState<Pin[] | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const closeSelected = useCallback(() => setSelected(null), []);

  const facts = useMemo(() => (pins ? pins.map(factsFromPin) : []), [pins]);
  const visible = useMemo(() => (pins ? applyFilters(pins, factsFromPin, filters) : []), [pins, filters]);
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
        if (initial) setSelected(initial);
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
          setSelected(null);
          setStack(null);
        } else if (props.stack) {
          setSelected(null);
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
            setSelected(pin);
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

    const url = new URL(window.location.href);
    if (selected) url.searchParams.set("p", selected.id);
    else url.searchParams.delete("p");
    window.history.replaceState(window.history.state, "", url);
  }, [selected, status]);

  // On a phone the sheet covers the bottom 70%, so bring the pin into the map left above it.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !phone || !selected || !m) return;
    const height = m.getContainer().clientHeight;
    m.easeTo({
      center: [selected.lng, selected.lat],
      offset: [0, pinOffset(height, detentTop("half", height))],
      duration: 350,
    });
  }, [selected, status, phone]);

  // Escape closes the card or the list.
  useEffect(() => {
    if (!selected && !stack) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setSelected(null);
      setStack(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, stack]);

  return (
    <div className={styles.frame} data-sheet={(phone && selected !== null) || undefined}>
      <div ref={box} className={styles.map} role="region" aria-label={MAP.title} />

      <div className={styles.bar}>
        {/* A plain GET form to the search screen. Shared filters go along. Closures are map only. */}
        <form role="search" action="/search" method="get" className={`${styles.glass} ${styles.search}`}>
          <label htmlFor="map-q" className="visually-hidden">
            {SEARCH.label}
          </label>
          <button type="submit" className={styles.searchSubmit} aria-label={SEARCH.title}>
            <SearchIcon size={20} />
          </button>
          <input
            id="map-q"
            className={styles.searchInput}
            type="search"
            name="q"
            placeholder={SEARCH.placeholder}
            enterKeyHint="search"
            autoComplete="off"
            maxLength={100}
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

      {status === "ready" && pins && visible.length === 0 && (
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
        (phone ? (
          <PlaceSheet key={selected.id} pin={selected} onClose={closeSelected} />
        ) : (
          <PinPreview key={selected.id} pin={selected} onClose={closeSelected} />
        ))}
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

function subscribePhone(onChange: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isPhone() {
  return window.matchMedia(PHONE).matches;
}
