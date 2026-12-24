"use client";

import { ABOUT, SEARCH } from "@/lib/copy";
import { forgetSearches, useRecentSearches } from "../search/recent-searches";
import styles from "./about.module.css";

/** Clears the searches this device remembers. */
export function ForgetSearches() {
  const any = useRecentSearches().length > 0;

  return (
    <div className={styles.device}>
      <p role="status">{any ? ABOUT.device.searches : ABOUT.device.noSearches}</p>
      {any && (
        <button type="button" className={styles.button} onClick={forgetSearches}>
          {SEARCH.clearRecent}
        </button>
      )}
    </div>
  );
}
