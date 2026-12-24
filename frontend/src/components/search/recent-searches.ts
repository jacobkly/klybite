// The last few searches, kept on this device and nowhere else. A tiny store over localStorage
// that the search and About pages share. Other tabs report changes through "storage".
import { useMemo, useSyncExternalStore } from "react";
import { cleanQuery } from "@/lib/search";

export const RECENT_KEY = "klybite:recent-searches";
export const MAX_RECENT = 6;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Storage can be blocked, so nothing here may throw. */
function readRaw(): string {
  try {
    return window.localStorage.getItem(RECENT_KEY) ?? "";
  } catch {
    return "";
  }
}

export function parseRecent(raw: string): string[] {
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((q): q is string => typeof q === "string" && cleanQuery(q) === q && q !== "").slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

/** Puts a search first and drops an older copy of it. */
export function rememberSearch(query: string): void {
  const q = cleanQuery(query);
  if (!q) return;
  const rest = parseRecent(readRaw()).filter((old) => old.toLowerCase() !== q.toLowerCase());
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify([q, ...rest].slice(0, MAX_RECENT)));
  } catch {
    return;
  }
  notify();
}

export function forgetSearches(): void {
  try {
    window.localStorage.removeItem(RECENT_KEY);
  } catch {
    return;
  }
  notify();
}

/** The remembered searches, newest first. Always empty on the server and on the first render. */
export function useRecentSearches(): string[] {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  return useMemo(() => parseRecent(raw), [raw]);
}
