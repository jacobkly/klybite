"use client";

import { useCallback, useEffect, useState } from "react";
import type { Here } from "@/lib/search";
import { PHONE } from "@/lib/use-media";

export type Locating = "off" | "finding" | "on" | "failed";

export type Located = { here: Here | null; locating: Locating; locate: () => void };

/** Where this person is, for sorting results by distance. It's only used on the device, never sent. */
export function useHere(): Located {
  const [here, setHere] = useState<Here | null>(null);
  const [locating, setLocating] = useState<Locating>("off");

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setLocating("failed");
    setLocating("finding");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setLocating("on");
      },
      () => setLocating("failed"),
      { maximumAge: 300_000, timeout: 10_000 },
    );
  }, []);

  // On a phone, use the location if the browser already allows it. Never ask without a tap.
  useEffect(() => {
    if (!window.matchMedia?.(PHONE).matches || !navigator.permissions) return;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((s) => {
        if (s.state === "granted") locate();
      })
      .catch(() => undefined);
  }, [locate]);

  return { here, locating, locate };
}
