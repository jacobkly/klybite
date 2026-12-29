"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { ApiError } from "@/lib/api";
import type { MaybeStore } from "@/lib/stores";
import type { Place, StoreSummary } from "@/lib/types";

export type Loaded<T> = { state: "idle" | "loading" | "missing"; place: null } | { state: "ok"; place: T };

/**
 * One request per place per visit, shared by every card that wants it.
 * Hovering the same pin twice is instant.
 */
function createLoader<T>(fetchOne: (id: string) => Promise<{ data: T }>) {
  const done = new Map<string, T | null>();
  const pending = new Map<string, Promise<T | null>>();

  function load(id: string): Promise<T | null> {
    if (done.has(id)) return Promise.resolve(done.get(id) ?? null);
    const inFlight = pending.get(id);
    if (inFlight) return inFlight;
    const request = fetchOne(id)
      .then((r) => {
        done.set(id, r.data);
        return r.data;
      })
      .catch((err: unknown) => {
        // A missing place stays missing. Anything else can be tried again later.
        if (err instanceof ApiError && err.status === 404) done.set(id, null);
        return null;
      })
      .finally(() => pending.delete(id));
    pending.set(id, request);
    return request;
  }

  function useLoaded(id: string | null): Loaded<T> {
    const [result, setResult] = useState<{ id: string; place: T | null } | null>(null);

    useEffect(() => {
      if (!id || done.has(id)) return;
      let live = true;
      load(id).then((place) => {
        if (live) setResult({ id, place });
      });
      return () => {
        live = false;
      };
    }, [id]);

    if (!id) return { state: "idle", place: null };
    const place = done.has(id) ? done.get(id) : result?.id === id ? result.place : undefined;
    if (place === undefined) return { state: "loading", place: null };
    return place ? { state: "ok", place } : { state: "missing", place: null };
  }

  /** Keeps what a list already loaded, so its cards open at once and without a request. */
  function seed(all: readonly (T & { id: string })[]) {
    for (const one of all) if (!done.get(one.id)) done.set(one.id, one);
  }

  function reset() {
    done.clear();
    pending.clear();
  }

  return { load, useLoaded, seed, reset };
}

const summaries = createLoader<StoreSummary>((id) => clientApi.placeSummary(id));
const places = createLoader<Place>((id) => clientApi.place(id));

/** A counter that came without the rest of its store gets loaded when it's wanted. */
export const seedSummaries = (all: readonly MaybeStore[]) =>
  summaries.seed(all.filter((p): p is StoreSummary => p.counters !== undefined || p.permits < 2));

/** The summary for a pin, loaded on demand. */
export const useSummary = summaries.useLoaded;

/** The full place, for the phone sheet. It has the maps links the summary doesn't. */
export const usePlace = places.useLoaded;

/** For tests. */
export function resetSummaries() {
  summaries.reset();
  places.reset();
}
