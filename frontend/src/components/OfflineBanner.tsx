"use client";

import { useSyncExternalStore } from "react";
import { OFFLINE } from "@/lib/copy";
import styles from "./OfflineBanner.module.css";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Whether the device has a connection. Always true on the server. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

/**
 * A small note while the device is offline. Nothing on the page is cleared, so whatever already
 * loaded stays readable. The live region is always there so screen readers hear the change.
 */
export function OfflineBanner() {
  const online = useOnline();
  return (
    <div role="status" className={styles.region}>
      {!online && <p className={styles.banner}>{OFFLINE}</p>}
    </div>
  );
}
