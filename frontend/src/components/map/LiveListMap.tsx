"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibre } from "maplibre-gl";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { isBusy } from "@/lib/api";
import { BUSY, MAP } from "@/lib/copy";
import { type Bounds, boundsOf } from "@/lib/geo";
import { type MapData, buildMapData } from "@/lib/map-data";
import type { Pin } from "@/lib/pins";
import { placeAt } from "@/lib/place-link";
import type { BoundaryFeature } from "@/lib/types";
import { DESKTOP, useMedia } from "@/lib/use-media";
import { DEFAULT_VIEW, LAYER, pinDetail } from "./layers";
import { addOutline, addPinLayers, createMap, drawPins, featureAt, loadMapKit, openCluster, raisePin } from "./live-map";
import { HoverCard, StackPanel } from "./MapPanels";
import styles from "./map.module.css";

export type ListMapData = { pins: Pin[]; outline?: BoundaryFeature };

type Status = "loading" | "ready" | "error" | "busy";
type Hover = { pin: Pin; x: number; y: number; below: boolean };

/** Room around the places when the map opens, in px. */
const FIT_PADDING = 40;
/** A tablet's small map is narrower than this, in px. */
const NARROW = 440;
/** Room at the bottom for the credit, which takes three lines on a narrow map and up to two on others. */
const CREDIT_ROOM = { narrow: 84, wide: 68 };
const FIT_MAX_ZOOM = 15;
/** A small map has to zoom out further than the full one to fit the whole county. */
const MIN_ZOOM = 6;
/** Half the widest hover card, plus a little air. Keeps the card off the map's sides. */
const HOVER_HALF = 152;
/** A pin this close to the top gets its hover card below it. */
const HOVER_ROOM = 88;
/** Space between a clicked pin and the card that opened for it. */
const CARD_GAP = 28;

/**
 * The map beside a list (S7, S8 and S9). It shows the list's places, or every place in an area,
 * with the same pins and cards as the full map. Hovering a row in the list lifts its pin.
 * `load` has to stay the same between renders, because a new one starts the map over.
 */
export function LiveListMap({ label, load }: { label: string; load: () => Promise<ListMapData> }) {
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const [data, setData] = useState<MapData | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>("loading");
  const [picked, setPicked] = useState<Pin[]>([]);
  const [hover, setHover] = useState<Hover | null>(null);
  const rowId = useRowPlace(frame);
  const desktop = useMedia(DESKTOP);

  useEffect(() => {
    const container = box.current;
    if (!container) return;
    let map: MapLibre | undefined;
    let cancelled = false;

    async function start(container: HTMLDivElement) {
      const [kit, { pins, outline }] = await Promise.all([loadMapKit(), load()]);
      if (cancelled) return;
      const data = buildMapData(pins);
      const bounds = outline ? outlineBounds(outline) : boundsOf(pins);
      const narrow = container.clientWidth < NARROW;
      const bottom = narrow ? CREDIT_ROOM.narrow : CREDIT_ROOM.wide;
      const padding = { top: FIT_PADDING, right: FIT_PADDING, bottom, left: FIT_PADDING };
      const view = bounds ? { bounds, fitBoundsOptions: { padding, maxZoom: FIT_MAX_ZOOM } } : DEFAULT_VIEW;
      const m = createMap(kit, container, { minZoom: MIN_ZOOM, ...view });
      map = m;
      mapRef.current = m;
      m.once("style.load", () => {
        if (outline) addOutline(m, outline);
        addPinLayers(m, kit.font, pinDetail(pins.length, narrow));
        drawPins(m, data);
        setData(data);
        setStatus("ready");
      });
      wire(m, data);
    }

    function wire(m: MapLibre, data: MapData) {
      m.on("click", (e) => {
        const hit = featureAt(m, e.point);
        const { pid, stack } = hit?.properties ?? {};
        if (hit && !stack && hit.layer.id === LAYER.clusters) return openCluster(m, hit);
        const pin = data.byId.get(String(pid));
        setPicked(stack ? (data.stacks.get(String(stack)) ?? []) : pin ? [pin] : []);
      });

      const hoverable = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
      m.on("mousemove", (e) => {
        const hit = featureAt(m, e.point);
        m.getCanvas().style.cursor = hit ? "pointer" : "";
        if (!hoverable) return;
        const pin = data.byId.get(String(hit?.properties.pid));
        if (!pin) return setHover(null);
        const at = m.project([pin.lng, pin.lat]);
        const right = m.getContainer().clientWidth - HOVER_HALF;
        const x = right > HOVER_HALF ? Math.min(Math.max(at.x, HOVER_HALF), right) : right / 2 + HOVER_HALF / 2;
        setHover((h) => (h?.pin.id === pin.id ? h : { pin, x, y: at.y, below: at.y < HOVER_ROOM }));
      });
      m.on("mouseout", () => setHover(null));
      m.on("movestart", () => setHover(null));
    }

    start(container).catch((err: unknown) => {
      if (!cancelled) setStatus(isBusy(err) ? "busy" : "error");
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, [attempt, load]);

  // A tablet's small map sits in the page, so scrolling past it shouldn't move the map.
  // A desktop's map stays put beside the list and takes the wheel like the full map does.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m) return;
    if (desktop) m.cooperativeGestures.disable();
    else m.cooperativeGestures.enable();
  }, [desktop, status]);

  useEffect(() => {
    if (status === "ready" && mapRef.current) raisePin(mapRef.current, "lifted", data?.byId.get(rowId ?? ""));
  }, [rowId, data, status]);

  // The clicked pin stands out, and moves clear of its card if the card covers it.
  useEffect(() => {
    const m = mapRef.current;
    if (status !== "ready" || !m) return;
    const pin = picked[0];
    raisePin(m, "selected", picked.length === 1 ? pin : null);
    const card = frame.current?.querySelector("section")?.getBoundingClientRect();
    if (!pin || !card) return;
    const top = m.getContainer().getBoundingClientRect();
    const at = m.project([pin.lng, pin.lat]);
    const hidden = card.bottom - top.top + CARD_GAP - at.y;
    if (hidden > 0 && at.x < card.right - top.left + CARD_GAP) m.panBy([0, -hidden], { duration: 300 });
  }, [picked, status]);

  const close = useCallback(() => setPicked([]), []);

  useEffect(() => {
    if (!picked.length) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [picked, close]);

  return (
    <div ref={frame} className={`${styles.frame} ${styles.beside}`}>
      <div ref={box} className={styles.map} role="region" aria-label={label} />

      {status === "loading" && (
        <p role="status" className={styles.status}>
          {MAP.loading}
        </p>
      )}
      {(status === "error" || status === "busy") && (
        <div role="alert" className={styles.error}>
          <p>{status === "busy" ? BUSY : MAP.failed}</p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              setStatus("loading");
              setAttempt((a) => a + 1);
            }}
          >
            {MAP.retry}
          </button>
        </div>
      )}

      {hover && hover.pin.id !== picked[0]?.id && (
        <HoverCard pin={hover.pin} x={hover.x} y={hover.y} below={hover.below} />
      )}
      {picked.length > 0 && <StackPanel key={picked[0]!.id} pins={picked} onClose={close} />}
    </div>
  );
}

/** The API sends west, south, east, north. */
function outlineBounds({ bbox: [west, south, east, north] }: BoundaryFeature): Bounds {
  return [
    [west!, south!],
    [east!, north!],
  ];
}

/**
 * The place whose row on this page is under the mouse or has focus. It listens on the page's
 * article, so the lists stay plain server-rendered links.
 */
function useRowPlace(inside: RefObject<HTMLElement | null>): string | null {
  const [id, setId] = useState<string | null>(null);

  useEffect(() => {
    const page = inside.current?.closest("article");
    if (!page) return;
    const show = (e: Event) => setId(placeAt(e.target));
    const clear = () => setId(null);
    page.addEventListener("pointerover", show);
    page.addEventListener("focusin", show);
    page.addEventListener("pointerleave", clear);
    page.addEventListener("focusout", clear);
    return () => {
      page.removeEventListener("pointerover", show);
      page.removeEventListener("focusin", show);
      page.removeEventListener("pointerleave", clear);
      page.removeEventListener("focusout", clear);
    };
  }, [inside]);

  return id;
}
