"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibre } from "maplibre-gl";
import { type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isBusy } from "@/lib/api";
import { clientApi } from "@/lib/api-client";
import { BUSY_RETRY_MS } from "@/lib/config";
import {
  BUSY,
  CLEAR_FILTERS,
  FILTERS,
  MAP,
  NO_FILTER_RESULTS,
  SEARCH,
  SPLIT,
  VIEWS,
  activeFilters,
  attributionLine,
} from "@/lib/copy";
import {
  type Filters,
  MAP_DIMS,
  NO_FILTERS,
  RESULT_DIMS,
  activeCount,
  applyFilters,
  countOptions,
  countiesPicked,
  factsFromPin,
  factsFromSummary,
  filterEntries,
  parseFilters,
  writeFilters,
} from "@/lib/filters";
import { type Bounds, boundsOf } from "@/lib/geo";
import type { OfficialGroup } from "@/lib/jurisdiction";
import { type MapData, type Mix, buildMapData } from "@/lib/map-data";
import { type Pin, decodePins } from "@/lib/pins";
import { placeLinkId } from "@/lib/place-link";
import { MAX_QUERY, cleanQuery } from "@/lib/search";
import { type MaybeStore, permitsOf } from "@/lib/stores";
import type { BoundaryFeature, InProgressFeature } from "@/lib/types";
import { DESKTOP, PHONE, ROOMY, WIDE, useMedia } from "@/lib/use-media";
import { detentTop, pinOffset } from "@/lib/sheet";
import { setBordersShown, useBordersShown } from "./borders-store";
import { countyBounds, pickedCounties } from "./county-lines";
import { DEFAULT_VIEW, LAYER, PLACE_ZOOM, inView } from "./layers";
import {
  type Hover,
  addCounties,
  addPinLayers,
  createMap,
  drawCounties,
  drawPins,
  featureAt,
  hoverAt,
  loadMapKit,
  openCluster,
  raisePin,
} from "./live-map";
import { FilterSheet } from "../filters/FilterSheet";
import { CloseIcon, FilterIcon, ListIcon, MapIcon, SearchIcon } from "../icons";
import { useOnline } from "../OfflineBanner";
import { ViewSwitch } from "../place/ViewSwitch";
import { SearchStart } from "../search/SearchStart";
import { rememberSearch } from "../search/recent-searches";
import { useHere } from "../search/useHere";
import { LetterKeys } from "./LetterKeys";
import { MapKey, MapKeyCard } from "./MapKey";
import { HoverCard, PinPreview, StackPanel } from "./MapPanels";
import { MapSummary } from "./MapSummary";
import { PlaceSheet } from "./PlaceSheet";
import { RESULTS_LIST, ResultsPanel } from "./ResultsPanel";
import { SplitPlace } from "./SplitPlace";
import { type MapSearch, useMapSearch } from "./useMapSearch";
import styles from "./map.module.css";

type Status = "loading" | "ready" | "error" | "busy";

/** The credit on a phone, in px. It wraps to two lines. */
const CREDIT_HEIGHT = 40;
/** How close a new search can zoom in to fit its results. */
const RESULTS_MAX_ZOOM = 15;
/** How long typing pauses before a search runs. */
const TYPEAHEAD_MS = 250;
/** One letter matches half the county, so typeahead waits for two. Enter searches for one. */
const MIN_TYPEAHEAD = 2;
/** The map moves for a new set of results, so while someone types it waits a bit longer. */
const FIT_MS = 600;
type County = { slug: string; name: string };
const NO_COUNTIES: readonly County[] = [];
const NO_MIX: Mix = { A: 0, B: 0, C: 0, D: 0, NEW: 0 };

type Props = {
  initialId: string | null;
  initialFilters?: Filters;
  /** The home page's Filters button lands here with the sheet open. */
  openFilters?: boolean;
  official?: readonly OfficialGroup[];
  /** The counties on the map, for their borders and the filter. */
  counties?: readonly County[];
  /** The search in `q`. */
  initialQuery?: string;
  /** What the server found for it. Without this the search runs on the device. */
  initialSearch?: MapSearch | null;
  /** Where the data is from and how fresh it is, for under search results. */
  credit?: string;
  /** A wide screen shows the place's card instead of the split, from `view=map`. */
  mapOnly?: boolean;
  /** A phone starts on the list, ready to type, from `view=list`. */
  startList?: boolean;
};

/**
 * Search and the live map on one page (S1, S2 and S3). A desktop has search and its results on the
 * left and the map on the right. A phone shows one at a time, with a button to switch.
 *
 * The pin snapshot loads once, then everything happens on the device, filters included. React
 * state is the source of truth for what's shown, and the map follows it.
 */
export function MapView({
  initialId,
  initialFilters = NO_FILTERS,
  openFilters = false,
  official = [],
  counties = NO_COUNTIES,
  initialQuery = "",
  initialSearch = null,
  credit = attributionLine(null, []),
  mapOnly = false,
  startList = false,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const placePanel = useRef<HTMLElement>(null);
  /** What opened the place, so closing it goes back there. */
  const opener = useRef<HTMLElement | null>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const dataRef = useRef<MapData | null>(null);
  const initialRef = useRef(initialId);
  /** The search that's showing or on its way, so typing doesn't run it twice. */
  const asked = useRef(initialSearch?.q ?? "");
  /** The last search came from typing, not from Enter or a tap. */
  const typed = useRef(false);
  /** The address has been read once, for coming back from a place's page. */
  const restored = useRef(false);
  const fitted = useRef<object | null>(null);
  /** The open place the map has zoomed in on. */
  const zoomedTo = useRef<string | null>(null);
  const searchRef = useRef(initialSearch);
  /** The picked counties the map has moved to. A link to one place stays on that place. */
  const fittedCounty = useRef(initialId ? countiesPicked(initialFilters).join(" ") : "");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [pins, setPins] = useState<Pin[] | null>(null);
  /** County borders, or null until we know which ones we have. */
  const [borders, setBorders] = useState<BoundaryFeature[] | null>(null);
  /** Counties we're working on. Only their borders, since their places aren't on the map yet. */
  const [inProgress, setInProgress] = useState<InProgressFeature[]>([]);
  const bordersShown = useBordersShown();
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
  /** The pins that are lifted, from a hovered or focused row. Their IDs with spaces between. */
  const [lifted, setLifted] = useState("");
  /** The map moved by hand since the last search, so "Search this area" shows. */
  const [moved, setMoved] = useState(false);
  const phone = useMedia(PHONE);
  const desktop = useMedia(DESKTOP);
  const wide = useMedia(WIDE);
  const roomy = useMedia(ROOMY);
  /** Open or closed by hand. Until then it follows the room there is. */
  const [keyOpen, setKeyOpen] = useState<boolean | null>(null);
  const { search, run, clear } = useMapSearch(initialSearch);
  const located = useHere();
  const online = useOnline();
  /** Phones and tablets show the list or the map. A desktop has both. */
  const [listOpen, setListOpen] = useState(!mapOnly && !initialId && (startList || initialQuery !== ""));
  const closeSelected = useCallback(() => setSelectedId(null), []);

  // The map shows only the pins of what search found.
  const results = search && search.places.length > 0 ? search.places : null;
  const onMap = desktop || !listOpen;
  const byId = useMemo(() => new Map((pins ?? []).map((p) => [p.id, p])), [pins]);
  const selected = (selectedId && byId.get(selectedId)) || null;
  // A desktop opens a place without leaving the map: beside it when wide, else over the left panel.
  const splitId = desktop && (split || !wide) ? selectedId : null;
  const splitOpen = wide && splitId !== null;
  const covered = splitId !== null && !wide;
  /** The open place's card on a wide map, where the way back to the split shows too. */
  const cardId = wide && !splitId && !stack ? (selected?.id ?? null) : null;
  const permitFacts = useCallback(
    (r: MaybeStore) => {
      const pin = byId.get(r.id);
      const known = factsFromSummary(r);
      return pin ? { ...factsFromPin(pin), inspected: known.inspected } : known;
    },
    [byId],
  );
  // A store is in when any one of its counters is
  const resultFacts = useCallback((r: MaybeStore) => permitsOf(r).map(permitFacts), [permitFacts]);

  const facts = useMemo(
    () => (results ? results.map(resultFacts) : pins ? pins.map(factsFromPin) : []),
    [results, resultFacts, pins],
  );
  const shownResults = useMemo(
    () => (results ? applyFilters(results, resultFacts, filters) : []),
    [results, resultFacts, filters],
  );
  const visible = useMemo(() => {
    if (!pins) return [];
    if (!results) return applyFilters(pins, factsFromPin, filters);
    const ids = new Set(applyFilters(results.flatMap(permitsOf), permitFacts, filters).map((r) => r.id));
    return pins.filter((p) => ids.has(p.id));
  }, [pins, results, permitFacts, filters]);
  const active = activeCount(filters);
  // The letters count what the panel is about: the results, or the places in view.
  const counts = useMemo(() => {
    if (results) return countOptions(facts, filters);
    if (!desktop || !pins || !bounds) return null;
    return countOptions(within(pins, bounds).map(factsFromPin), filters);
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
        addCounties(m);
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

  // The borders are extra, so the map works the same without any that fail.
  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled(counties.map((c) => clientApi.boundaries(c.slug, "county", "full"))).then((all) => {
      if (!cancelled) setBorders(all.flatMap((r) => (r.status === "fulfilled" ? r.value.features : [])));
    });
    clientApi.countiesInProgress().then(
      ({ features }) => {
        // An older copy can still list a county that's on the map by now
        const live = new Set(counties.map((c) => c.slug));
        if (!cancelled) setInProgress(features.filter((f) => !live.has(f.properties.jurisdiction)));
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [counties]);

  useEffect(() => {
    if (status !== "ready" || !mapRef.current || !borders) return;
    drawCounties(
      mapRef.current,
      bordersShown ? borders : pickedCounties(borders, filters.county),
      filters.county,
      bordersShown ? inProgress : [],
    );
  }, [borders, inProgress, bordersShown, filters.county, status]);

  // Coming back from a place's page, the server only knows the search this page was opened with.
  // The address has the latest one, so pick up from there. This has to run before the next two.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const params = new URL(window.location.href).searchParams;
    const q = cleanQuery(params.get("q") ?? undefined);
    if (q === cleanQuery(initialQuery)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address can only be read after hydration
    setQuery(q);
    setFilters(parseFilters(params, q ? RESULT_DIMS : MAP_DIMS));
    setListOpen(params.get("view") !== "map" && (q !== "" || params.get("view") === "list"));
  }, [initialQuery]);

  // Back closes the place a desktop opened beside the map, and Forward opens it again.
  useEffect(() => {
    function onPop() {
      const { pathname, searchParams: params } = new URL(window.location.href);
      if (pathname !== "/map") return;
      const q = cleanQuery(params.get("q") ?? undefined);
      setQuery(q);
      setFilters(parseFilters(params, q ? RESULT_DIMS : MAP_DIMS));
      setSelectedId(params.get("p"));
      setSplit(params.get("view") !== "map");
      setStack(null);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // The URL keeps the search and the filters, so the page can be shared or reloaded as it is.
  const q = search?.q ?? "";
  useEffect(() => {
    const url = new URL(window.location.href);
    const params = writeFilters(url.searchParams, filters);
    if (q) params.set("q", q);
    else params.delete("q");
    params.delete("filters");
    url.search = params.toString();
    window.history.replaceState(window.history.state, "", url);
  }, [q, filters]);

  // The map draws whatever React says is selected.
  useEffect(() => {
    if (status === "ready" && mapRef.current) raisePin(mapRef.current, "selected", selected ? [selected] : []);
  }, [selected, status]);

  // The URL keeps the open place and which view is showing. A place with no pin and no split has
  // nothing on screen, so it's left out.
  const shownId = splitId ?? selected?.id ?? null;
  const mapView = desktop ? shownId !== null && wide && !split : q !== "" && !listOpen;
  const listView = !desktop && q === "" && listOpen;
  useEffect(() => {
    const url = new URL(window.location.href);
    if (shownId) url.searchParams.set("p", shownId);
    else url.searchParams.delete("p");
    if (mapView) url.searchParams.set("view", "map");
    else if (listView) url.searchParams.set("view", "list");
    else url.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", url);
  }, [shownId, mapView, listView]);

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

  useEffect(() => {
    searchRef.current = search;
  }, [search]);

  // Picking a place zooms in on it. After that the map stays put, unless something hides the place,
  // so switching views or zooming back out doesn't bring it back.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m) return;
    const pin = shownId ? byId.get(shownId) : undefined;
    if (!pin) {
      zoomedTo.current = null;
      return;
    }
    const picked = zoomedTo.current !== pin.id;
    zoomedTo.current = pin.id;
    // The place matters more than all the results now, even when those haven't been fitted yet
    if (picked) fitted.current = searchRef.current;
    const closer = picked && m.getZoom() < PLACE_ZOOM;
    const to = { center: [pin.lng, pin.lat] as [number, number], ...(closer && { zoom: PLACE_ZOOM }) };
    const duration = closer ? 700 : 350;
    const frame = m.getContainer();
    const { clientWidth: width, clientHeight: height } = frame;

    // On a phone the sheet covers the bottom 70%, so the pin goes into the map left above it.
    if (phone) {
      // The credit sits under the search bar while the sheet is open, so it's the lowest thing on top.
      // It can still be empty on a shared link, so leave room for its two lines.
      const credit = frame.querySelector(".maplibregl-ctrl-bottom-right");
      const top = credit ? credit.getBoundingClientRect().top - frame.getBoundingClientRect().top + CREDIT_HEIGHT : 0;
      m.easeTo({ ...to, offset: [0, pinOffset(height, detentTop("half", height), top)], duration });
      return;
    }
    const left = desktop ? rightEdge(m, covered ? placePanel.current : side.current) : 0;
    if (!closer && inView(m.project([pin.lng, pin.lat]), { width, height }, left)) return;
    m.easeTo({ ...to, offset: [left / 2, 0], duration });
  }, [shownId, splitOpen, covered, desktop, phone, byId, status]);

  // A new search starts at the top of its list.
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [q]);

  // Hovering or focusing a result lifts its pin.
  useEffect(() => {
    if (status === "ready" && mapRef.current) {
      raisePin(
        mapRef.current,
        "lifted",
        lifted.split(" ").flatMap((id) => byId.get(id) ?? []),
      );
    }
  }, [lifted, byId, status]);

  /** Moves the map to show all of `bounds`, clear of whatever covers it. */
  const fit = useCallback(
    (m: MapLibre, bounds: Bounds | null) => {
      if (!bounds) return;
      m.fitBounds(bounds, {
        padding: desktop
          ? { top: 64, bottom: 48, left: rightEdge(m, side.current) + 48, right: 64 }
          : { top: 110, bottom: 150, left: 40, right: 40 },
        maxZoom: RESULTS_MAX_ZOOM,
        duration: 600,
      });
    },
    [desktop],
  );

  // A new search brings its results into view, clear of whatever covers the map. Once per search.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m || search?.status !== "ready" || !search.fit) return;
    if (fitted.current === search) return;
    const timer = setTimeout(
      () => {
        // Someone picked a place while this waited, and the map is on its way there
        if (fitted.current === search) return;
        fitted.current = search;
        const { county } = filters;
        const there = search.places.filter((r) => county.length === 0 || county.includes(r.jurisdiction.slug));
        fit(m, boundsOf(there.flatMap((r) => (r.location ? [r.location] : []))));
      },
      typed.current ? FIT_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [search, status, fit, filters]);

  // Picking a county, or a label only it uses, brings all of it into view, or the search's results
  // there. Once per pick.
  useEffect(() => {
    const m = mapRef.current;
    const slugs = countiesPicked(filters);
    const picked = slugs.join(" ");
    if (!picked) fittedCounty.current = "";
    if (status !== "ready" || !m || !borders || fittedCounty.current === picked) return;
    fittedCounty.current = picked;
    fit(m, (results ? null : countyBounds(borders, slugs)) ?? boundsOf(visible));
  }, [filters, borders, results, visible, status, fit]);

  const closeSearch = useCallback(() => {
    asked.current = "";
    clear();
    setLifted("");
    setMoved(false);
    // Pins don't know when a place was inspected, so that filter only works on results
    setFilters((f) => (f.within ? { ...f, within: null } : f));
  }, [clear]);

  const ask = useCallback(
    (next: string) => {
      asked.current = next;
      setLifted("");
      setMoved(false);
      void run(next);
    },
    [run],
  );

  // Typeahead. Waits for a pause in typing, and skips what's already showing.
  useEffect(() => {
    const next = cleanQuery(query);
    if (next === asked.current || (next && next.length < MIN_TYPEAHEAD)) return;
    const timer = setTimeout(
      () => {
        typed.current = true;
        if (next) ask(next);
        else closeSearch();
      },
      next ? TYPEAHEAD_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [query, ask, closeSearch]);

  // Enter, a recent search, or trying again.
  const submit = useCallback(
    (raw: string) => {
      const next = cleanQuery(raw);
      typed.current = false;
      setQuery(raw);
      setSelectedId(null);
      setStack(null);
      if (!next) return closeSearch();
      rememberSearch(next);
      ask(next);
    },
    [ask, closeSearch],
  );

  // A search that failed offline runs again by itself once there's a connection
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && search?.status === "error") ask(search.q);
    wasOnline.current = online;
  }, [online, search, ask]);

  const searchArea = useCallback(() => {
    const m = mapRef.current;
    if (!m || !search) return;
    const { lat, lng } = m.getCenter();
    setMoved(false);
    void run(search.q, { lat, lng });
  }, [run, search]);

  const switched = useRef(false);
  // Map only keeps the pin and its card. A place with no pin has nothing left to show.
  const showMapOnly = useCallback(() => {
    setSplit(false);
    if (!selected) setSelectedId(null);
    switched.current = true;
  }, [selected]);
  const showSplit = useCallback(() => {
    setSplit(true);
    switched.current = true;
  }, []);

  // The switch is drawn anew in the other view. Keep the keyboard on it.
  useEffect(() => {
    if (!switched.current) return;
    switched.current = false;
    frame.current?.querySelector<HTMLElement>(`[aria-label="${VIEWS.label}"] button`)?.focus({ preventScroll: true });
  }, [split]);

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

  // The header's and the pill's link to this page starts it over. Without this it would do nothing,
  // since the router only knows the address the page was opened with.
  useEffect(() => {
    function onClick(e: globalThis.MouseEvent) {
      if (!isPlainClick(e) || frame.current?.contains(e.target as Node)) return;
      const href = (e.target as Element).closest?.("a")?.getAttribute("href");
      if (href !== "/map" && href !== "/map?view=list") return;
      e.preventDefault();
      setQuery("");
      setFilters(NO_FILTERS);
      setSelectedId(null);
      setStack(null);
      setListOpen(href !== "/map");
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  /** A click on one of the ways in that's already this page, like bakeries. */
  function openWayIn(e: MouseEvent<HTMLElement>): boolean {
    if (!isPlainClick(e)) return false;
    const href = (e.target as Element).closest("a")?.getAttribute("href");
    if (!href?.startsWith("/map?")) return false;
    changeFilters(parseFilters(new URLSearchParams(href.slice("/map?".length)), MAP_DIMS));
    setListOpen(false);
    return true;
  }

  const letters = <LetterKeys value={filters} mix={mix ?? NO_MIX} disabled={!mix} onChange={changeFilters} />;

  return (
    <div
      ref={frame}
      className={styles.frame}
      data-sheet={(phone && selected !== null) || undefined}
      data-split={splitOpen || undefined}
      data-switch={cardId !== null || undefined}
      data-list={listOpen || undefined}
      // On a desktop, a link to a place opens it next to the map instead of leaving it.
      // This runs before the link's own click, so the link sees it handled.
      onClickCapture={(e) => {
        if (openWayIn(e)) return e.preventDefault();
        const id = desktop ? placeLinkId(e) : null;
        if (!id) return;
        e.preventDefault();
        opener.current = (e.target as Element).closest("a");
        // Gives Back something to close
        if (!selectedId) window.history.pushState(window.history.state, "", window.location.href);
        setSelectedId(id);
        setStack(null);
        setSplit(true);
      }}
    >
      <div ref={box} className={styles.map} role="region" aria-label={MAP.title} inert={!onMap} />

      <div ref={side} className={styles.side} inert={covered}>
        <div className={styles.bar}>
          {/* A plain GET form, so search works before JavaScript loads. Filters go along. */}
          <form
            role="search"
            action="/map"
            method="get"
            className={`${styles.chrome} ${styles.search}`}
            onSubmit={(e) => {
              e.preventDefault();
              submit(query);
              // Puts a phone's keyboard away, so the results have the screen
              if (!desktop) input.current?.blur();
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
              onFocus={() => setListOpen(true)}
              onKeyDown={(e) => {
                // Down from search goes into the results
                const first = e.key === "ArrowDown" && document.querySelector<HTMLElement>(`#${RESULTS_LIST} a`);
                if (!first) return;
                e.preventDefault();
                first.focus();
              }}
              placeholder={SEARCH.placeholder}
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={MAX_QUERY}
            />
            {query && (
              <button
                type="button"
                className={styles.searchClear}
                aria-label={SEARCH.clear}
                onClick={() => {
                  setQuery("");
                  input.current?.focus();
                }}
              >
                <CloseIcon size={18} />
              </button>
            )}
            {filterEntries(filters).map(([k, v]) => (
              <input key={`${k}=${v}`} type="hidden" name={k} value={v} />
            ))}
          </form>
          <button
            type="button"
            className={`${styles.chrome} ${styles.filterButton}`}
            aria-label={active ? activeFilters(active) : FILTERS.open}
            disabled={!pins && !results}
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

        <div ref={body} className={styles.sideBody}>
          {search ? (
            <ResultsPanel
              search={search}
              places={shownResults}
              active={hover?.pin?.id ?? selectedId}
              credit={credit}
              located={located}
              onHover={(ids) => setLifted(ids.join(" "))}
              onOpen={() => rememberSearch(search.q)}
              onRetry={() => ask(search.q)}
              onClearFilters={() => setFilters(NO_FILTERS)}
              onLeaveTop={() => input.current?.focus()}
            >
              {letters}
            </ResultsPanel>
          ) : (
            <>
              {status !== "error" && status !== "busy" && (
                <div className={styles.inView}>
                  <MapSummary shown={counts?.total ?? 0} mix={mix}>
                    {letters}
                  </MapSummary>
                </div>
              )}
              <SearchStart onPick={submit} />
            </>
          )}
        </div>
      </div>

      {!desktop && (listOpen || search) && !selected && !stack && (
        <button
          type="button"
          className={styles.toggle}
          onClick={() => {
            setListOpen(!listOpen);
            input.current?.blur();
          }}
        >
          {listOpen ? <MapIcon size={18} /> : <ListIcon size={18} />}
          {listOpen ? SEARCH.showMap : SEARCH.showList}
        </button>
      )}

      {search && onMap && moved && !covered && !selected && search.status !== "loading" && (
        <button type="button" className={styles.thisArea} onClick={searchArea}>
          <SearchIcon size={16} />
          {SEARCH.thisArea}
        </button>
      )}

      {onMap && status === "ready" && pins && visible.length === 0 && (!results || !desktop) && (
        <div role="status" className={styles.error}>
          <p>{NO_FILTER_RESULTS}</p>
          <button type="button" className={styles.retry} onClick={() => setFilters(NO_FILTERS)}>
            {CLEAR_FILTERS}
          </button>
        </div>
      )}

      {status === "loading" && onMap && (!desktop || search) && (
        <p role="status" className={styles.status}>
          {MAP.loading}
        </p>
      )}

      {onMap && (status === "error" || status === "busy") && (
        <div role="alert" className={styles.error}>
          <p>{status === "busy" ? BUSY : MAP.failed}</p>
          <button type="button" className={styles.retry} onClick={retry}>
            {MAP.retry}
          </button>
        </div>
      )}

      {!desktop && onMap && !selected && !stack && (
        <MapKey borders={bordersShown} onBorders={setBordersShown} inProgress={inProgress.length > 0} />
      )}
      {desktop && !covered && !stack && (!selected || splitOpen) && (
        <MapKeyCard
          open={keyOpen ?? (roomy && !splitOpen)}
          onToggle={setKeyOpen}
          borders={bordersShown}
          onBorders={setBordersShown}
          inProgress={inProgress.length > 0}
        />
      )}

      {hover && hover.key !== selected?.id && <HoverCard hover={hover} />}
      {cardId && (
        <div className={styles.switch}>
          <ViewSwitch id={cardId} current="map" onSplit={showSplit} />
        </div>
      )}
      {selected &&
        onMap &&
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
          back={covered ? (search ? SPLIT.toResults : SPLIT.toMap) : undefined}
          onMap={covered ? closeSelected : showMapOnly}
        />
      )}
      {stack && onMap && <StackPanel key={stack[0]?.id} pins={stack} onClose={() => setStack(null)} />}

      {sheet && (pins || results) && (
        <FilterSheet
          value={filters}
          items={facts}
          dims={results ? RESULT_DIMS : MAP_DIMS}
          official={official}
          countyNames={Object.fromEntries(counties.map((c) => [c.slug, c.name]))}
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

/** Not a click that opens a new tab or saves the link. */
function isPlainClick(e: Pick<globalThis.MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/** Where a panel on the left ends, in the map's own px. */
function rightEdge(m: MapLibre, panel: HTMLElement | null): number {
  return panel ? panel.getBoundingClientRect().right - m.getContainer().getBoundingClientRect().left : 0;
}

function within(pins: Pin[], [[west, south], [east, north]]: Bounds): Pin[] {
  return pins.filter((p) => p.lng >= west && p.lng <= east && p.lat >= south && p.lat <= north);
}
