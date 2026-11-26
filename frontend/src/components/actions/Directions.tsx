"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ACTIONS } from "@/lib/copy";
import {
  type MapsApp,
  type MapsLinks,
  type MapsOption,
  detectPlatform,
  directionsPlan,
  readMapsApp,
  saveMapsApp,
} from "@/lib/directions";
import { ChevronIcon, DirectionsIcon, ExternalIcon } from "../icons";
import styles from "./actions.module.css";
import own from "./Directions.module.css";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * Hands off to the person's own maps app. The server renders a plain Google Maps link,
 * then the browser swaps in the right handoff for the device.
 */
export function Directions({ links }: { links: MapsLinks }) {
  const platform = useSyncExternalStore(noSubscribe, currentPlatform, () => null);
  const remembered = useSyncExternalStore(subscribeMapsApp, rememberedApp, () => null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const plan = directionsPlan(platform, links, remembered);

  if (plan.kind === "link") {
    return (
      <a href={plan.href} className={`${styles.action} ${styles.primary}`} {...(plan.newTab ? NEW_TAB : {})}>
        <DirectionsIcon />
        {ACTIONS.directions}
      </a>
    );
  }

  if (plan.kind === "split") {
    return <SplitDirections primary={plan.primary} options={plan.options} />;
  }

  return (
    <>
      <button
        type="button"
        className={`${styles.action} ${styles.primary}`}
        aria-haspopup="dialog"
        onClick={() => setSheetOpen(true)}
      >
        <DirectionsIcon />
        {ACTIONS.directions}
      </button>
      {sheetOpen && <OpenInSheet options={plan.options} onClose={() => setSheetOpen(false)} />}
    </>
  );
}

/** iPhone: a small sheet that asks once, then remembers on this device. */
function OpenInSheet({ options, onClose }: { options: MapsOption[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={own.sheet}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A tap on the dimmed backdrop lands on the dialog itself.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <h2 id={titleId} className={own.sheetTitle}>
        {ACTIONS.openIn}
      </h2>
      <ul className={own.options}>
        {options.map((o) => (
          <li key={o.app}>
            <a href={o.href} className={own.option} onClick={() => chooseApp(o.app, onClose)}>
              {o.label}
              <ChevronIcon size={16} className={own.optionChevron} />
            </a>
          </li>
        ))}
      </ul>
      <button type="button" className={own.cancel} onClick={() => ref.current?.close()}>
        {ACTIONS.cancel}
      </button>
    </dialog>
  );
}

/** Mac: Google Maps in one click, Apple Maps one click further. */
function SplitDirections({ primary, options }: { primary: MapsOption; options: MapsOption[] }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    }
    function onPointer(e: PointerEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className={`${styles.wrap} ${own.split}`}>
      <a href={primary.href} className={`${styles.action} ${styles.primary} ${own.splitMain}`} {...NEW_TAB}>
        <DirectionsIcon />
        {ACTIONS.directions}
      </a>
      <button
        ref={toggleRef}
        type="button"
        className={`${styles.action} ${styles.primary} ${own.splitMore}`}
        aria-label={ACTIONS.moreMaps}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronIcon size={16} className={own.down} />
      </button>
      {open && (
        <ul id={menuId} className={own.menu}>
          {options.map((o) => (
            <li key={o.app}>
              <a href={o.href} className={own.menuItem} onClick={() => setOpen(false)} {...NEW_TAB}>
                {o.label}
                <ExternalIcon size={14} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// The device never changes while the page is open.
function noSubscribe() {
  return () => {};
}

function currentPlatform() {
  return detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
}

// The remembered app lives in localStorage. Other tabs report changes through "storage".
const mapsAppListeners = new Set<() => void>();

function subscribeMapsApp(listener: () => void) {
  mapsAppListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    mapsAppListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function deviceStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function rememberedApp() {
  return readMapsApp(deviceStorage());
}

function chooseApp(app: MapsApp, then: () => void) {
  saveMapsApp(deviceStorage(), app);
  for (const listener of mapsAppListeners) listener();
  then();
}
