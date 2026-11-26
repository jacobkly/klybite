// The maps app this device remembers for Directions, as a tiny store that the place page and
// the About page share. It lives in localStorage. Other tabs report changes through "storage".
import { useSyncExternalStore } from "react";
import { type MapsApp, forgetMapsApp, readMapsApp, saveMapsApp } from "@/lib/directions";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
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

const notify = () => listeners.forEach((listener) => listener());

/** The remembered app, or null. Always null on the server and on the first render. */
export function useRememberedMapsApp(): MapsApp | null {
  return useSyncExternalStore(subscribe, () => readMapsApp(deviceStorage()), () => null);
}

export function rememberMapsApp(app: MapsApp): void {
  saveMapsApp(deviceStorage(), app);
  notify();
}

export function forgetRememberedMapsApp(): void {
  forgetMapsApp(deviceStorage());
  notify();
}
