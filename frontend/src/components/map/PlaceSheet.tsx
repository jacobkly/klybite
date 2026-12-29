"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { MAP, SHEET, lastInspectedLine } from "@/lib/copy";
import { mapsLinks } from "@/lib/directions";
import { displayName, formatAddress, typeLabel } from "@/lib/format";
import { ratingFromPlace } from "@/lib/place";
import type { Pin } from "@/lib/pins";
import { PEEK, type Stop, detentTop, settle } from "@/lib/sheet";
import { Directions } from "../actions/Directions";
import actions from "../actions/actions.module.css";
import { ChevronIcon, CloseIcon } from "../icons";
import { LocalContext } from "../place/LocalContext";
import { ClosedTag } from "../rating/Closure";
import { Rating } from "../rating/Rating";
import { TierBadge } from "../rating/TierBadge";
import map from "./map.module.css";
import styles from "./PlaceSheet.module.css";
import { usePlace } from "./useSummary";

/** Movement under this many px is a tap, so buttons inside the sheet still work. */
const SLOP = 6;
/** Only the last bit of a drag decides whether it was a flick. */
const VELOCITY_WINDOW = 100;
/** Fallback in case transitionend never fires, like when the tab is hidden. */
const CLOSE_AFTER = 450;
/** A click this soon after a drag ends is the drag's own click, not a tap. */
const CLICK_AFTER_DRAG = 300;

type Sample = { y: number; t: number };
type Drag = { startY: number; startTop: number; height: number; moved: boolean; samples: Sample[] };

/**
 * The phone card for a tapped pin. It opens at 70% so Directions shows without scrolling.
 * Drag it up for the full place page, down to tuck it away or close it.
 * Only transform animates, so it stays smooth on older phones.
 */
export function PlaceSheet({ pin, onClose, now }: { pin: Pin; onClose: () => void; now?: Date }) {
  const router = useRouter();
  const { state, place } = usePlace(pin.id);
  // Undoes whatever a drag left on window, if the sheet goes away mid-drag.
  const cleanups = useRef(new Set<() => void>());
  const [stop, setStop] = useState<Stop>("half");
  const [dragTop, setDragTop] = useState<number | null>(null);
  const href = `/p/${pin.id}`;

  useEffect(() => {
    router.prefetch(href);
  }, [router, href]);

  useEffect(() => {
    const pending = cleanups.current;
    return () => {
      for (const undo of pending) undo();
    };
  }, []);

  // Once it's slid out, tell the map. The timer covers a transition that never ends.
  useEffect(() => {
    if (stop !== "closed") return;
    const timer = window.setTimeout(onClose, CLOSE_AFTER);
    return () => window.clearTimeout(timer);
  }, [stop, onClose]);

  function goTo(next: Stop) {
    setStop(next);
    if (next === "full") router.push(href);
  }

  /**
   * The drag listens on window, so it keeps following the pointer when it leaves the sheet.
   * That happens with a quick mouse drag, since only touch captures the pointer by itself.
   */
  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0 || stop === "closed") return;
    const sheet = e.currentTarget;
    const pointer = e.pointerId;
    const height = sheet.offsetHeight;
    const d: Drag = {
      startY: e.clientY,
      startTop: detentTop(stop, height),
      height,
      moved: false,
      // This runs in a pointer handler, not during render. The rule can't tell the difference here.
      // eslint-disable-next-line react-hooks/purity
      samples: [{ y: e.clientY, t: performance.now() }],
    };
    const topAt = (y: number) => {
      const top = d.startTop + (y - d.startY);
      // Past the top it resists instead of stopping dead.
      return top < 0 ? top / 3 : top;
    };

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      if (!d.moved) {
        if (Math.abs(ev.clientY - d.startY) < SLOP) return;
        d.moved = true;
        // Capture only once it's a drag. Capturing on press would steal clicks from the buttons inside.
        try {
          sheet.setPointerCapture?.(pointer);
        } catch {
          // The pointer is already gone. The window listeners still have it.
        }
      }
      d.samples.push({ y: ev.clientY, t: performance.now() });
      setDragTop(topAt(ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      stopListening();
      if (!d.moved) return;
      d.samples.push({ y: ev.clientY, t: performance.now() });
      setDragTop(null);
      swallowNextClick();
      goTo(settle(topAt(ev.clientY), velocity(d.samples), d.height));
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      stopListening();
      setDragTop(null);
    };
    function stopListening() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      cleanups.current.delete(stopListening);
    }

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    cleanups.current.add(stopListening);
  }

  /** The click that ends a drag isn't a tap, wherever it lands. Not on a link, not on the map. */
  function swallowNextClick() {
    const swallow = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      forget();
    };
    const timer = window.setTimeout(forget, CLICK_AFTER_DRAG);
    function forget() {
      window.removeEventListener("click", swallow, true);
      window.clearTimeout(timer);
      cleanups.current.delete(forget);
    }
    window.addEventListener("click", swallow, true);
    cleanups.current.add(forget);
  }

  const style = { "--peek": `${PEEK}px` } as CSSProperties;
  if (dragTop !== null) style.transform = `translateY(${dragTop}px)`;

  return (
    <section
      aria-label={MAP.selected}
      aria-busy={state === "loading"}
      className={styles.sheet}
      data-stop={stop}
      data-dragging={dragTop !== null || undefined}
      style={style}
      onPointerDown={onPointerDown}
      // A mouse drag that starts on a link would pick the link up and cancel the sheet drag.
      onDragStart={(e) => e.preventDefault()}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "transform" && stop === "closed") onClose();
      }}
    >
      <button
        type="button"
        className={styles.handle}
        aria-label={stop === "peek" ? SHEET.more : SHEET.less}
        aria-expanded={stop !== "peek"}
        onClick={() => setStop((s) => (s === "peek" ? "half" : "peek"))}
      >
        <span className={styles.grip} />
      </button>
      <button type="button" className={map.close} aria-label={MAP.close} onClick={() => setStop("closed")}>
        <CloseIcon size={18} />
      </button>

      <div className={styles.body}>
        {state === "ok" ? (
          <>
            <h2 className={map.name}>{displayName(place)}</h2>
            {place.counter && <p className={map.counter}>{place.counter}</p>}
            <p className={map.meta}>
              {[typeLabel(place.type), formatAddress(place.address.line1)].filter(Boolean).join(" · ")}
            </p>
            <Rating rating={ratingFromPlace(place)} now={now} />
            {lastInspectedLine(place.last_inspection_date) && (
              <p className={map.meta}>{lastInspectedLine(place.last_inspection_date)}</p>
            )}
          </>
        ) : (
          <div className={map.fallback}>
            <TierBadge tier={pin.tier} size="card" />
            {pin.recentlyClosed && <ClosedTag />}
            {state === "loading" ? (
              <span className={map.skeleton} aria-label={MAP.loading} />
            ) : (
              <p className={map.meta}>{MAP.missing}</p>
            )}
          </div>
        )}

        <div className={`${actions.actions} ${styles.actions}`}>
          {place && mapsLinks(place) && <Directions links={mapsLinks(place)!} />}
          <Link href={href} className={actions.action}>
            {MAP.details}
            <ChevronIcon size={16} />
          </Link>
        </div>

        {place?.local_context && (
          <section aria-labelledby="sheet-around" className={styles.around}>
            <h3 id="sheet-around">{SHEET.around}</h3>
            <LocalContext context={place.local_context} metric={place.klybite_rating?.metric ?? null} />
          </section>
        )}
      </div>
    </section>
  );
}

/** px per ms over the last moment of the drag. Holding still before letting go counts as zero. */
function velocity(samples: Sample[]): number {
  const last = samples[samples.length - 1];
  const first = samples.find((s) => last.t - s.t <= VELOCITY_WINDOW) ?? last;
  const dt = last.t - first.t;
  return dt > 0 ? (last.y - first.y) / dt : 0;
}
