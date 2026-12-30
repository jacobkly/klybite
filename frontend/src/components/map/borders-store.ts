// Whether the map shows county borders. They're on unless this device turned them off, and only
// "off" is saved. A tiny store over localStorage, like the one for recent searches.
import { useSyncExternalStore } from "react";

export const BORDERS_KEY = "klybite:county-borders";

const listeners = new Set<() => void>();
/** The choice for this visit, for when storage is blocked. */
let unsaved: boolean | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function shown(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return window.localStorage.getItem(BORDERS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setBordersShown(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(BORDERS_KEY);
    else window.localStorage.setItem(BORDERS_KEY, "off");
    unsaved = null;
  } catch {
    unsaved = on;
  }
  listeners.forEach((listener) => listener());
}

/** Always on on the server and on the first render. */
export function useBordersShown(): boolean {
  return useSyncExternalStore(subscribe, shown, () => true);
}
