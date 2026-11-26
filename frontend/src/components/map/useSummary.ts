"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { ApiError } from "@/lib/api";
import type { PlaceSummary } from "@/lib/types";

// One request per place per visit. Hovering the same pin twice is instant.
const done = new Map<string, PlaceSummary | null>();
const pending = new Map<string, Promise<PlaceSummary | null>>();

export function loadSummary(id: string): Promise<PlaceSummary | null> {
  if (done.has(id)) return Promise.resolve(done.get(id) ?? null);
  const inFlight = pending.get(id);
  if (inFlight) return inFlight;
  const request = clientApi
    .placeSummary(id)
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

export type SummaryState =
  | { state: "idle" | "loading" | "missing"; place: null }
  | { state: "ok"; place: PlaceSummary };

/** The summary for a pin, loaded on demand. */
export function useSummary(id: string | null): SummaryState {
  const [result, setResult] = useState<{ id: string; place: PlaceSummary | null } | null>(null);

  useEffect(() => {
    if (!id || done.has(id)) return;
    let live = true;
    loadSummary(id).then((place) => {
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

/** For tests. */
export function resetSummaries() {
  done.clear();
  pending.clear();
}
